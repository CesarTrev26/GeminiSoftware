// Allowed values for the status columns. The admin panel uses the same lists
// (gemini-astro/src/scripts/admin/data.ts); keep both in sync.

export const CONTACT_STATUSES = ['NEW', 'IN_PROGRESS', 'CONTACTED', 'CONVERTED', 'ARCHIVED'] as const;
export const QUOTE_STATUSES = ['NEW', 'REVIEWING', 'QUOTED', 'WON', 'LOST'] as const;
export const CONVERSATION_STATUSES = ['ACTIVE', 'POTENTIAL_LEAD', 'HOT_LEAD', 'CONVERTED', 'CLOSED'] as const;

export type ContactStatus = (typeof CONTACT_STATUSES)[number];
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

/** Spellings saved by earlier versions of the admin panel. */
const LEGACY: Record<string, string> = {
  PENDING: 'NEW',
  RESOLVED: 'CONVERTED',
  ACCEPTED: 'WON',
  REJECTED: 'LOST',
};

/** Returns the canonical status, or null when the value is not allowed. */
export function normalizeStatus<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  const candidate = (allowed as readonly string[]).includes(upper) ? upper : LEGACY[upper];
  return candidate && (allowed as readonly string[]).includes(candidate) ? (candidate as T) : null;
}

/**
 * Order used when the AI escalates a conversation. CONVERTED and CLOSED are
 * outside the scale: people set them and the AI never overrides them.
 */
export const LEAD_RANK: Record<string, number> = { ACTIVE: 0, POTENTIAL_LEAD: 1, HOT_LEAD: 2 };
