// Data loading and caching for the admin panel. Views paint from the cache
// immediately and refresh in the background, so switching sections is instant.
import { API_ORIGIN } from '@/lib/config';
import { api, ApiError } from './api';
import type {
  Contact,
  ConversationSummary,
  Paged,
  Project,
  Quote,
  Service,
  Stats,
  StatusCount,
  StatusDef,
} from './types';

const PAGE_SIZE = 100;

// ---------- Status vocabularies ----------
// Older versions of the panel saved other spellings; `normalize*` folds them
// into the current set so filters and counts treat them as the same state.
export const CONTACT_STATUS: Record<string, StatusDef> = {
  NEW: { label: 'Nuevo', tone: 'info' },
  IN_PROGRESS: { label: 'En seguimiento', tone: 'warn' },
  CONTACTED: { label: 'Contactado', tone: 'neutral' },
  CONVERTED: { label: 'Convertido', tone: 'good' },
  ARCHIVED: { label: 'Archivado', tone: 'neutral' },
};
const CONTACT_LEGACY: Record<string, string> = { PENDING: 'NEW', RESOLVED: 'CONVERTED' };

export const QUOTE_STATUS: Record<string, StatusDef> = {
  NEW: { label: 'Nueva', tone: 'info' },
  REVIEWING: { label: 'En revisión', tone: 'warn' },
  QUOTED: { label: 'Cotizada', tone: 'neutral' },
  WON: { label: 'Ganada', tone: 'good' },
  LOST: { label: 'Perdida', tone: 'bad' },
};
const QUOTE_LEGACY: Record<string, string> = { PENDING: 'NEW', ACCEPTED: 'WON', REJECTED: 'LOST' };

export const CONVERSATION_STATUS: Record<string, StatusDef> = {
  HOT_LEAD: { label: 'Lead caliente', tone: 'hot' },
  POTENTIAL_LEAD: { label: 'Lead potencial', tone: 'warn' },
  ACTIVE: { label: 'Activa', tone: 'info' },
  CONVERTED: { label: 'Convertida', tone: 'good' },
  CLOSED: { label: 'Cerrada', tone: 'neutral' },
};

const normalize = (status: string, known: Record<string, StatusDef>, legacy: Record<string, string>, fallback: string) => {
  const key = String(status || '').toUpperCase();
  if (known[key]) return key;
  return legacy[key] ?? fallback;
};
export const contactStatus = (status: string): string => normalize(status, CONTACT_STATUS, CONTACT_LEGACY, 'NEW');
export const quoteStatus = (status: string): string => normalize(status, QUOTE_STATUS, QUOTE_LEGACY, 'NEW');
export const conversationStatus = (status: string): string => normalize(status, CONVERSATION_STATUS, {}, 'ACTIVE');

// ---------- Cache ----------
export const cache = {
  stats: null as Stats | null,
  projects: null as Project[] | null,
  services: null as Service[] | null,
  contacts: null as Paged<Contact> | null,
  quotes: null as Paged<Quote> | null,
  conversations: null as Paged<ConversationSummary> | null,
};

export function clearCache(): void {
  cache.stats = null;
  cache.projects = null;
  cache.services = null;
  cache.contacts = null;
  cache.quotes = null;
  cache.conversations = null;
}

/** Tells the shell that the numbers in the navigation may have changed. */
const changed = () => document.dispatchEvent(new CustomEvent('admin:counts'));

interface ListResponse<T> {
  data: T[];
  pagination?: { total?: number; page?: number; pages?: number };
}

async function loadPage<T>(path: string, page: number, previous: Paged<T> | null): Promise<Paged<T>> {
  const res = await api<ListResponse<T>>(`${path}?limit=${PAGE_SIZE}&page=${page}`);
  const items = Array.isArray(res.data) ? res.data : [];
  return {
    items: page > 1 && previous ? [...previous.items, ...items] : items,
    total: res.pagination?.total ?? items.length,
    page,
    pages: res.pagination?.pages ?? 1,
  };
}

export async function loadProjects(): Promise<Project[]> {
  const res = await api<ListResponse<Project>>('/projects');
  cache.projects = (res.data ?? []).map((project) => ({
    ...project,
    tags: Array.isArray(project.tags) ? project.tags : [],
    results: Array.isArray(project.results) ? project.results : [],
    images: Array.isArray(project.images) ? project.images : [],
  }));
  return cache.projects;
}

export async function loadServices(): Promise<Service[]> {
  const res = await api<ListResponse<Service>>('/services');
  cache.services = [...(res.data ?? [])].sort((a, b) => a.order - b.order);
  return cache.services;
}

export async function loadContacts(page = 1): Promise<Paged<Contact>> {
  cache.contacts = await loadPage<Contact>('/contacts', page, cache.contacts);
  return cache.contacts;
}

export async function loadQuotes(page = 1): Promise<Paged<Quote>> {
  cache.quotes = await loadPage<Quote>('/quotes', page, cache.quotes);
  return cache.quotes;
}

export async function loadConversations(page = 1): Promise<Paged<ConversationSummary>> {
  cache.conversations = await loadPage<ConversationSummary>('/ai/conversations', page, cache.conversations);
  return cache.conversations;
}

const tally = <T extends { status: string }>(paged: Paged<T>, norm: (s: string) => string): StatusCount => {
  const byStatus: Record<string, number> = {};
  for (const item of paged.items) {
    const key = norm(item.status);
    byStatus[key] = (byStatus[key] ?? 0) + 1;
  }
  return { total: paged.total, byStatus };
};

const fold = (count: StatusCount | undefined, norm: (s: string) => string): StatusCount => {
  const byStatus: Record<string, number> = {};
  for (const [status, n] of Object.entries(count?.byStatus ?? {})) {
    const key = norm(status);
    byStatus[key] = (byStatus[key] ?? 0) + n;
  }
  return { total: count?.total ?? 0, byStatus };
};

/**
 * Counts for the overview and the navigation. Uses the /stats endpoint; a
 * backend that does not have it yet gets the same numbers derived from the
 * lists (exact up to the first 100 records of each).
 */
export async function loadStats(): Promise<Stats> {
  try {
    const res = await api<{ data: Stats }>('/stats');
    cache.stats = {
      ...res.data,
      contacts: fold(res.data.contacts, contactStatus),
      quotes: fold(res.data.quotes, quoteStatus),
      conversations: fold(res.data.conversations, conversationStatus),
    };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
    const [projects, services, contacts, quotes, conversations] = await Promise.all([
      cache.projects ?? loadProjects(),
      cache.services ?? loadServices(),
      cache.contacts ?? loadContacts(),
      cache.quotes ?? loadQuotes(),
      cache.conversations ?? loadConversations(),
    ]);
    cache.stats = {
      projects: {
        total: projects.length,
        published: projects.filter((p) => p.published).length,
        featured: projects.filter((p) => p.featured).length,
        inProgress: projects.filter((p) => p.inProgress).length,
      },
      services: { total: services.length, published: services.filter((s) => s.published).length },
      contacts: tally(contacts, contactStatus),
      quotes: tally(quotes, quoteStatus),
      conversations: tally(conversations, conversationStatus),
    };
  }
  changed();
  return cache.stats;
}

/** Refreshes the counts after a change, without surfacing errors. */
export function refreshStats(): void {
  loadStats().catch(() => undefined);
}

// ---------- Images ----------
/** Absolute URL for an image stored by the backend (`/uploads/…`). */
export const imageUrl = (url: string): string => (url.startsWith('/uploads/') ? `${API_ORIGIN}${url}` : url);

/** Small variant the backend writes next to every uploaded WebP. */
export function thumbUrl(url: string): string {
  const absolute = imageUrl(url);
  return absolute.includes('/uploads/') && /\.webp$/i.test(absolute) ? absolute.replace(/\.webp$/i, '-sm.webp') : absolute;
}
