// What a visitor typed in one form, to fill the others: the chat's first form,
// the contact form and the quote questionnaire. Kept only in this browser
// (localStorage); fields the visitor already filled are never overwritten.

export interface Visitor {
  name?: string;
  phone?: string;
  email?: string;
  /** One of CHAT_INTERESTS */
  interest?: string;
}

const KEY = 'gemini_visitor';

/** Choices in the chat's form. Keep in sync with gemini-backend/src/services/ai/intake.ts. */
export const CHAT_INTERESTS = [
  'Sitio web',
  'Tienda en línea',
  'App móvil',
  'Software a medida',
  'Marketing digital',
  'Diseño UI/UX',
  'Mantenimiento o soporte',
  'Otro',
] as const;

/** The contact form's service options for each chat interest. */
export const CONTACT_SERVICE_FOR_INTEREST: Record<string, string> = {
  'Sitio web': 'web',
  'Tienda en línea': 'web',
  'App móvil': 'mobile',
  'Software a medida': 'software',
  'Marketing digital': 'marketing',
  'Diseño UI/UX': 'design',
  'Mantenimiento o soporte': 'other',
  Otro: 'other',
};

export function readVisitor(): Visitor {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!stored || typeof stored !== 'object') return {};
    const visitor: Visitor = {};
    for (const key of ['name', 'phone', 'email', 'interest'] as const) {
      const value = (stored as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.trim()) visitor[key] = value.trim().slice(0, 160);
    }
    return visitor;
  } catch {
    return {};
  }
}

export function rememberVisitor(update: Visitor): void {
  try {
    const next = readVisitor();
    for (const [key, value] of Object.entries(update) as Array<[keyof Visitor, string | undefined]>) {
      if (typeof value === 'string' && value.trim()) next[key] = value.trim().slice(0, 160);
    }
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode): nothing to remember
  }
}

/** Sets a field's value only when it is empty. */
export function prefill(field: HTMLInputElement | HTMLSelectElement | null | undefined, value: string | undefined): void {
  if (!field || !value || field.value) return;
  if (field instanceof HTMLSelectElement && !Array.from(field.options).some((option) => option.value === value)) return;
  field.value = value;
}
