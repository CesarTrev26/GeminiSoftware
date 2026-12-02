// What the assistant knows about the portfolio and services. Built from the
// database (published content only) and cached for a few minutes; project and
// service edits in the admin panel clear the cache immediately.
import { config } from '../../config';
import { prisma } from '../../lib/prisma';
import { fold, parseList, truncate } from '../../utils/text';

export interface CatalogProject {
  slug: string;
  title: string;
  category: string;
  client: string | null;
  year: string | null;
  description: string;
  tags: string[];
  results: Array<{ value: string; label: string }>;
  featured: boolean;
  inProgress: boolean;
  /** Folded names the assistant may use for this project in a reply */
  aliases: string[];
  /** Folded text used for keyword search */
  searchText: string;
}

export interface CatalogService {
  slug: string;
  title: string;
  description: string;
  features: string[];
}

export interface Knowledge {
  projects: CatalogProject[];
  services: CatalogService[];
  builtAt: number;
}

const TTL_MS = 5 * 60 * 1000;
/** Upper bound on projects described to the model (the prompt grows with each) */
const MAX_PROJECTS = 40;

let cached: Knowledge | null = null;
let building: Promise<Knowledge> | null = null;

export function invalidateKnowledge(): void {
  cached = null;
}

/** Folded text for matching names: no accents, no apostrophes, single spaces. */
export const foldName = (value: unknown) =>
  fold(value)
    .replace(/[’'`´]/g, '')
    .replace(/\s+/g, ' ');

function parseResults(value: string | null): Array<{ value: string; label: string }> {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) =>
        item && typeof item === 'object'
          ? { value: String((item as { value?: unknown }).value ?? ''), label: String((item as { label?: unknown }).label ?? '') }
          : { value: String(item ?? ''), label: '' },
      )
      .filter((r) => r.value);
  } catch {
    return [];
  }
}

async function build(): Promise<Knowledge> {
  const [projects, services] = await Promise.all([
    prisma.project.findMany({
      where: { published: true },
      orderBy: [{ featured: 'desc' }, { order: 'asc' }, { createdAt: 'desc' }],
      take: MAX_PROJECTS,
      select: {
        slug: true,
        title: true,
        category: true,
        client: true,
        year: true,
        description: true,
        tags: true,
        results: true,
        featured: true,
        inProgress: true,
      },
    }),
    prisma.service.findMany({
      where: { published: true },
      orderBy: { order: 'asc' },
      select: { slug: true, title: true, description: true, features: true },
    }),
  ]);

  const catalog: CatalogProject[] = projects.map((p) => {
    const tags = parseList(p.tags);
    // "ANIDA - Sitio Web Inmobiliario" can be mentioned as "ANIDA"
    const shortName = p.title.split(/\s+[-–—|:]\s+/)[0];
    return {
      slug: p.slug,
      title: p.title,
      category: p.category,
      client: p.client,
      year: p.year,
      description: p.description,
      tags,
      results: parseResults(p.results),
      featured: p.featured,
      inProgress: p.inProgress,
      aliases: [...new Set([foldName(p.title), foldName(shortName)])].filter((alias) => alias.length >= 3),
      searchText: foldName([p.title, p.category, p.client, p.description, tags.join(' ')].join(' ')),
    };
  });

  dropAmbiguousAliases(catalog, config.company.name);

  return {
    projects: catalog,
    services: services.map((s) => ({
      slug: s.slug,
      title: s.title,
      description: truncate(s.description, 220),
      features: parseList(s.features).slice(0, 8),
    })),
    builtAt: Date.now(),
  };
}

export async function getKnowledge(): Promise<Knowledge> {
  if (cached && Date.now() - cached.builtAt < TTL_MS) return cached;
  building ??= build()
    .then((knowledge) => {
      cached = knowledge;
      return knowledge;
    })
    .finally(() => {
      building = null;
    });
  return building;
}

/**
 * A short name that is also a client, part of another title or the company
 * itself ("NEST", "Gemini Software") is ambiguous: for those projects only the
 * full title counts as a mention. The first alias is always the full title.
 */
export function dropAmbiguousAliases(catalog: CatalogProject[], companyName: string): void {
  const company = foldName(companyName);
  for (const project of catalog) {
    project.aliases = project.aliases.filter((alias, index) => {
      if (index === 0) return true;
      if (alias === company) return false;
      return !catalog.some(
        (other) => other !== project && (containsWord(foldName(other.client), alias) || containsWord(foldName(other.title), alias)),
      );
    });
  }
}

function containsWord(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(haystack);
}

/** Projects the assistant named in its reply, in order of appearance. */
export function projectsMentioned(reply: string, projects: CatalogProject[], limit = 3): CatalogProject[] {
  const text = foldName(reply);
  return projects
    .map((project) => {
      const positions = project.aliases
        .map((alias) => {
          const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return text.search(new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`));
        })
        .filter((index) => index >= 0);
      return { project, position: positions.length ? Math.min(...positions) : -1 };
    })
    .filter((entry) => entry.position >= 0)
    .sort((a, b) => a.position - b.position)
    .slice(0, limit)
    .map((entry) => entry.project);
}

/** Words that say nothing about which project the visitor wants. */
const STOPWORDS = new Set(
  (
    'a al algo algun alguna algunos como con cual cuales de del el ella ellos en es esa ese eso esta este esto ' +
    'estos ha han hay la las lo los me mi mis muestrame muestren mostrar muy ni no nos o otro para pero por ' +
    'que quiero quisiera se ser si sin sobre su sus tal te tiene tienen todo tu un una uno unos y ya ver ' +
    'proyecto proyectos ejemplo ejemplos trabajo trabajos portafolio portfolio hacen hicieron han hecho ' +
    'pueden puedes podrian tienes ustedes favor gracias hola buenas dias tardes noches'
  ).split(/\s+/),
);

/** Keyword search over the published portfolio (accent-insensitive). */
export function findProjects(query: string, projects: CatalogProject[], limit = 3): CatalogProject[] {
  const words = foldName(query)
    .split(/[^a-z0-9.+#]+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
  if (!words.length) return [];
  return projects
    .map((project) => {
      let score = 0;
      const title = foldName(project.title);
      const category = foldName(project.category);
      const tags = project.tags.map(foldName);
      for (const word of words) {
        if (title.includes(word)) score += 4;
        if (category.includes(word)) score += 3;
        if (tags.some((tag) => tag.includes(word))) score += 3;
        else if (project.searchText.includes(word)) score += 1;
      }
      if (score > 0 && project.featured) score += 0.5;
      return { project, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.project);
}

/** The card the chat widget shows for a project. */
export const projectCard = (project: CatalogProject) => ({
  slug: project.slug,
  title: project.title,
  category: project.category,
  description: truncate(project.description, 140),
});
