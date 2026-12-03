// Small text helpers shared by controllers, emails and the AI assistant.

/** Escapes a value for HTML text or a quoted attribute (emails are HTML). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

/** Lowercase without accents, for forgiving comparisons ("Móvil" ~ "movil"). */
export function fold(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

/** Trims a string and caps its length; anything that is not a string becomes undefined. */
export function cleanString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  // Drop control characters except tab and newlines
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return cleaned ? cleaned.slice(0, maxLength) : undefined;
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
export const isEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value);

/** First email address found in free text. */
export function findEmail(text: string): string | undefined {
  const match = text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/i);
  return match && isEmail(match[0]) ? match[0].toLowerCase() : undefined;
}

/** First phone-like number (8-15 digits) found in free text. */
export function findPhone(text: string): string | undefined {
  const match = text.match(/(?:\+?\d[\d\s().-]{7,}\d)/);
  if (!match) return undefined;
  const digits = match[0].replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? match[0].trim() : undefined;
}

/**
 * Number for a wa.me link: 10-digit Mexican numbers get the 52 country code,
 * numbers that already include it are left alone.
 */
export function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `52${digits}`;
  return digits;
}

/** Parses a JSON array or a comma-separated string into a list of strings. */
export function parseList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map((item) => String(item).trim()).filter(Boolean);
  } catch {
    // Not JSON: fall through to the comma-separated form
  }
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Shortens text to `max` characters on a word boundary. */
/** "Sitio web" → "sitio web", but "UI/UX" or "SEO" stay as they are. */
export const lowerFirst = (text: string): string => (/^\p{Lu}\p{Ll}/u.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
