// Isomorphic project helpers: used at build time by the Astro pages and in the
// browser when the project list is refreshed from the API. Keeping the card
// template here means the server-rendered and client-rendered markup can never
// drift apart.
import { API_ORIGIN } from './config';

export interface ProjectImage {
  url: string;
  srcset?: string;
  alt?: string | null;
  caption?: string | null;
}

export interface ProjectResult {
  label: string;
  value: string;
}

export interface Project {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  category: string;
  client?: string | null;
  description: string;
  longDescription?: string | null;
  images: ProjectImage[];
  tags: string[];
  results: ProjectResult[];
  year?: string | null;
  duration?: string | null;
  website?: string | null;
  projectType?: string | null;
  inProgress: boolean;
  featured: boolean;
  updatedAt?: string;
}

type Raw = Record<string, unknown>;

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

/** The API returns some list fields as arrays and others as JSON strings. */
export function parseList<T = unknown>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Screenshots that ship with the site. They are used when the API has no
 * images for a project, so a card never renders as an empty gradient.
 */
const LOCAL_IMAGES: Record<string, string[]> = {
  'anida-sitio-inmobiliario': ['Anida_Portfolio', 'Anida_Portfolio_1'],
  'we2t-desarrollo-inmobiliario': ['WE2T_Portfolio', 'WE2T_Portfolio_1'],
  'w3st-desarrollo-residencial': ['W3ST_Portfolio_1'],
  'rise-tower-landing': ['Rise_Portfolio', 'Rise_Portfolio_1'],
  'sistema-entregas-nest': ['Nestspace_Portfolio_1'],
};

function localImage(base: string, alt: string): ProjectImage {
  return {
    url: `/img/${base}-lg.webp`,
    srcset: `/img/${base}-sm.webp 400w, /img/${base}-md.webp 800w, /img/${base}-lg.webp 1200w`,
    alt,
  };
}

function remoteImage(rawUrl: string, alt: string, caption?: string | null): ProjectImage {
  const url = rawUrl.startsWith('/uploads/') ? `${API_ORIGIN}${rawUrl}` : rawUrl;
  // The backend writes -sm/-md/-lg WebP variants next to every upload.
  const isUpload = url.includes('/uploads/') && /\.webp$/i.test(url);
  const base = url.replace(/\.webp$/i, '');
  return {
    url,
    srcset: isUpload ? `${base}-sm.webp 400w, ${base}-md.webp 800w, ${base}-lg.webp 1200w` : undefined,
    alt,
    caption,
  };
}

export function normalizeProject(raw: Raw): Project {
  const title = str(raw.title) ?? 'Proyecto';
  const slug = str(raw.slug) ?? '';

  let images: ProjectImage[] = parseList<Raw>(raw.images)
    .filter((img) => str(img?.url))
    .map((img) => remoteImage(str(img.url) as string, str(img.alt) ?? title, str(img.caption)));

  const thumbnail = str(raw.thumbnail);
  if (images.length === 0 && thumbnail) images = [remoteImage(thumbnail, title)];
  if (images.length === 0 && LOCAL_IMAGES[slug]) {
    images = LOCAL_IMAGES[slug].map((base) => localImage(base, title));
  }

  const results = parseList<unknown>(raw.results)
    .map((r) =>
      r && typeof r === 'object'
        ? { label: String((r as Raw).label ?? ''), value: String((r as Raw).value ?? '') }
        : { label: '', value: String(r ?? '') },
    )
    .filter((r) => r.value);

  return {
    id: String(raw.id ?? slug),
    slug,
    title,
    subtitle: str(raw.subtitle),
    category: str(raw.category) ?? 'Proyecto',
    client: str(raw.client),
    description: str(raw.description) ?? '',
    longDescription: str(raw.longDescription),
    images,
    tags: parseList<unknown>(raw.tags).map(String).filter(Boolean),
    results,
    year: str(raw.year),
    duration: str(raw.duration),
    website: str(raw.website),
    projectType: str(raw.projectType),
    inProgress: raw.inProgress === true,
    featured: raw.featured === true,
    updatedAt: str(raw.updatedAt) ?? undefined,
  };
}

/** Cheap fingerprint used to decide whether the client needs to re-render. */
export function projectsSignature(projects: Project[]): string {
  return projects.map((p) => `${p.id}:${p.updatedAt ?? ''}:${p.images.length}`).join('|');
}

function initials(title: string): string {
  const words = title.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  return (words[0]?.[0] ?? 'G').toUpperCase() + (words[1]?.[0] ?? '').toUpperCase();
}

function hue(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) % 360;
  return 185 + (h % 50); // stay inside the brand's cyan-to-blue range
}

const ARROW =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M17 8l4 4m0 0l-4 4m4-4H3"/></svg>';
const CHEVRON_L =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>';
const CHEVRON_R =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>';

interface CardOptions {
  index?: number;
  /** Larger layout used for the two highlighted projects on /portfolio. */
  large?: boolean;
  /** Load the first image eagerly (above-the-fold cards). */
  eager?: boolean;
  sizes?: string;
}

/** One project card. Every interpolated value is HTML-escaped. */
export function projectCardHTML(project: Project, options: CardOptions = {}): string {
  const { index = 0, large = false, eager = false } = options;
  const sizes = options.sizes ?? (large ? '(min-width: 1024px) 50vw, 100vw' : '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw');
  const href = `/portfolio/${encodeURIComponent(project.slug)}`;
  const title = escapeHtml(project.title);
  const many = project.images.length > 1;

  const slides = project.images.length
    ? project.images
        .map(
          (img, i) => `
        <a class="carousel__slide" href="${href}" tabindex="-1" aria-hidden="true">
          <img src="${escapeHtml(img.url)}"${img.srcset ? ` srcset="${escapeHtml(img.srcset)}" sizes="${sizes}"` : ''} alt="${escapeHtml(img.alt || project.title)}" width="1200" height="750" loading="${eager && i === 0 ? 'eager' : 'lazy'}" decoding="async" />
        </a>`,
        )
        .join('')
    : `
        <a class="carousel__slide project-cover" href="${href}" tabindex="-1" aria-hidden="true" style="--cover-hue:${hue(project.slug)}">
          <span class="project-cover__grid"></span>
          <span class="project-cover__mark">${escapeHtml(initials(project.title))}</span>
          <span class="project-cover__label">${escapeHtml(project.category)}</span>
        </a>`;

  const controls = many
    ? `
        <button type="button" class="carousel__btn carousel__btn--prev" data-carousel-prev aria-label="Imagen anterior de ${title}">${CHEVRON_L}</button>
        <button type="button" class="carousel__btn carousel__btn--next" data-carousel-next aria-label="Imagen siguiente de ${title}">${CHEVRON_R}</button>
        <div class="carousel__dots">${project.images
          .map((_, i) => `<button type="button" class="carousel__dot${i === 0 ? ' is-active' : ''}" data-carousel-dot="${i}" aria-label="Imagen ${i + 1} de ${project.images.length}"></button>`)
          .join('')}</div>`
    : '';

  const meta = [project.client, project.year].filter(Boolean).map(escapeHtml).join(' · ');
  const tags = project.tags.slice(0, large ? 4 : 3);
  const extraTags = project.tags.length - tags.length;
  const results =
    large && project.results.length
      ? `<ul class="project-card__results">${project.results
          .slice(0, 3)
          .map((r) => `<li><strong>${escapeHtml(r.value)}</strong><span>${escapeHtml(r.label)}</span></li>`)
          .join('')}</ul>`
      : '';

  return `
    <article class="project-card${large ? ' project-card--large' : ''}" data-tilt data-tilt-max="5" data-reveal="up" data-category="${escapeHtml(project.category)}" style="--i:${index % 6}">
      <div class="project-card__media">
        <div class="project-card__bar" aria-hidden="true"><i></i><i></i><i></i><span>${escapeHtml(project.slug)}</span></div>
        <div class="carousel" data-carousel>
          <div class="carousel__track" data-carousel-track>${slides}</div>${controls}
        </div>
        <div class="project-card__badges">
          <span class="badge badge--light">${escapeHtml(project.category)}</span>
          ${project.inProgress ? '<span class="badge badge--amber">En progreso</span>' : ''}
          ${large && project.featured ? '<span class="badge badge--cyan">Destacado</span>' : ''}
        </div>
      </div>
      <div class="project-card__body">
        ${meta ? `<p class="project-card__meta">${meta}</p>` : ''}
        <h3 class="project-card__title"><a href="${href}">${title}</a></h3>
        <p class="project-card__text">${escapeHtml(project.description)}</p>
        ${results}
        <ul class="project-card__tags">
          ${tags.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
          ${extraTags > 0 ? `<li class="is-more">+${extraTags}</li>` : ''}
        </ul>
        <span class="project-card__cta" aria-hidden="true">Ver proyecto ${ARROW}</span>
      </div>
    </article>`;
}
