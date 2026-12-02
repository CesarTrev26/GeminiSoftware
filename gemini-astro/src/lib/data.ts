// Build-time / server-side data access. Every call has a timeout and a
// fallback so a slow or sleeping backend can never break a build or a page.
import { API_URL } from './config';
import { normalizeProject, parseList, type Project } from './projects';

type Raw = Record<string, unknown>;

async function getJSON(path: string, timeoutMs = 10000, attempt = 1): Promise<Raw | null> {
  try {
    const response = await fetch(`${API_URL}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return null;
    const data = (await response.json()) as Raw;
    return data && data.success ? data : null;
  } catch (error) {
    // One retry: the backend sleeps when idle and its first response can time out,
    // and a static build should not bake in fallback content because of that.
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return getJSON(path, timeoutMs, attempt + 1);
    }
    console.warn(`[data] ${path} no disponible:`, error instanceof Error ? error.message : error);
    return null;
  }
}

export async function getProjects(options: { featured?: boolean } = {}): Promise<Project[]> {
  const data = await getJSON(`/projects${options.featured ? '?featured=true' : ''}`);
  return parseList<Raw>(data?.data)
    .map(normalizeProject)
    .filter((p) => p.slug);
}

export type ProjectLookup = { status: 'found'; project: Project } | { status: 'missing' } | { status: 'unavailable' };

/**
 * A project page must tell "this project does not exist" (404) apart from
 * "the backend did not answer" (503). Treating an outage as a 404 would tell
 * search engines that real pages are gone.
 */
export async function getProject(slug: string, attempt = 1): Promise<ProjectLookup> {
  try {
    const response = await fetch(`${API_URL}/projects/${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(10000) });
    if (response.status === 404) return { status: 'missing' };
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as Raw;
    if (data?.success && data.data && typeof data.data === 'object') {
      return { status: 'found', project: normalizeProject(data.data as Raw) };
    }
    return { status: 'missing' };
  } catch (error) {
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return getProject(slug, attempt + 1);
    }
    console.warn(`[data] proyecto ${slug} no disponible:`, error instanceof Error ? error.message : error);
    return { status: 'unavailable' };
  }
}

export interface Service {
  icon: string;
  title: string;
  description: string;
  features: string[];
  /** Anchor on /servicios that describes this service, when one exists. */
  href: string;
}

// The /servicios page is hand-written; map each icon to its section there.
const SERVICE_ANCHORS: Record<string, string> = {
  code: 'desarrollo-web',
  mobile: 'apps-moviles',
  software: 'software-medida',
  marketing: 'marketing-digital',
  design: 'diseno-uxui',
  maintenance: 'mantenimiento',
};

const serviceHref = (icon: string) => (SERVICE_ANCHORS[icon] ? `/servicios#${SERVICE_ANCHORS[icon]}` : '/servicios');

const FALLBACK_SERVICES: Service[] = [
  {
    icon: 'code',
    title: 'Desarrollo Web',
    description: 'Sitios web modernos, rápidos y optimizados para SEO. Desde landing pages hasta plataformas complejas.',
    features: ['React / Next.js / Astro', 'E-commerce', 'CMS Personalizados', 'Progressive Web Apps'],
  },
  {
    icon: 'mobile',
    title: 'Apps Móviles',
    description: 'Aplicaciones nativas e híbridas para iOS y Android que destacan en las tiendas de aplicaciones.',
    features: ['React Native', 'Flutter', 'iOS Nativo', 'Android Nativo'],
  },
  {
    icon: 'software',
    title: 'Software a Medida',
    description: 'Soluciones empresariales personalizadas: CRM, ERP, automatización y sistemas de gestión.',
    features: ['CRM / ERP', 'Automatización', 'Integraciones API', 'Dashboards'],
  },
  {
    icon: 'marketing',
    title: 'Marketing Digital',
    description: 'Estrategias de marketing que generan resultados: SEO, SEM, redes sociales y más.',
    features: ['SEO / SEM', 'Social Media', 'Email Marketing', 'Analytics'],
  },
  {
    icon: 'design',
    title: 'Diseño UX/UI',
    description: 'Interfaces intuitivas y atractivas que mejoran la experiencia del usuario y las conversiones.',
    features: ['Wireframes', 'Prototipos', 'Design Systems', 'User Research'],
  },
  {
    icon: 'maintenance',
    title: 'Mantenimiento',
    description: 'Soporte continuo, actualizaciones de seguridad y optimización de rendimiento.',
    features: ['Hosting', 'Backups', 'Monitoreo 24/7', 'Actualizaciones'],
  },
].map((s) => ({ ...s, href: serviceHref(s.icon) }));

export async function getServices(): Promise<Service[]> {
  const data = await getJSON('/services');
  const services = parseList<Raw>(data?.data)
    .filter((s) => typeof s.title === 'string' && s.title)
    .map((s) => {
      const icon = typeof s.icon === 'string' && s.icon ? s.icon : 'code';
      return {
        icon,
        title: String(s.title),
        description: String(s.description ?? ''),
        // The API stores features as a JSON string, not an array.
        features: parseList<unknown>(s.features).map(String).filter(Boolean),
        href: serviceHref(icon),
      };
    });
  return services.length ? services : FALLBACK_SERVICES;
}
