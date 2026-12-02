// Shared UI helpers for the admin panel: escaping, icons, toasts, dialogs,
// formatters and the small building blocks every view renders.
import type { StatusDef, Tone } from './types';

export function esc(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

export function qs<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Admin: falta el elemento ${selector}`);
  return el;
}

export const qsa = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] =>
  Array.from(root.querySelectorAll<T>(selector));

// ---------- Icons (24×24, stroke) ----------
const ICONS: Record<string, string> = {
  home: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  folder: 'M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z',
  grid: 'M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z',
  mail: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  doc: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
  chat: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z',
  plus: 'M12 4v16m8-8H4',
  x: 'M6 18L18 6M6 6l12 12',
  edit: 'M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z',
  trash:
    'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16',
  eye: 'M15 12a3 3 0 11-6 0 3 3 0 016 0zM2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z',
  'eye-off':
    'M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21',
  star: 'M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z',
  search: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
  external: 'M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14',
  check: 'M5 13l4 4L19 7',
  'check-circle': 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
  up: 'M5 15l7-7 7 7',
  down: 'M19 9l-7 7-7-7',
  left: 'M15 19l-7-7 7-7',
  right: 'M9 5l7 7-7 7',
  refresh:
    'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
  download: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4',
  upload: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12',
  logout: 'M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1',
  key: 'M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z',
  sun: 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z',
  moon: 'M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z',
  phone:
    'M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z',
  copy: 'M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z',
  image:
    'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z',
  alert:
    'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  info: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  fire: 'M17.657 18.657A8 8 0 016.343 7.343S7 9 9 10c0-2 .5-5 2.986-7C14 5 16.09 5.777 17.656 7.343A7.975 7.975 0 0120 13a7.975 7.975 0 01-2.343 5.657z',
  text: 'M4 6h16M4 12h16M4 18h7',
  columns: 'M9 4H5a1 1 0 00-1 1v14a1 1 0 001 1h4m0-16v16m0-16h6m-6 16h6m0-16h4a1 1 0 011 1v14a1 1 0 01-1 1h-4m0-16v16',
  user: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
};

export function icon(name: string, className = ''): string {
  const d = ICONS[name] ?? ICONS.info;
  return `<svg class="ico ${className}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
}

/** Icon whose path markup comes from src/lib/icons (service icons). */
export const rawIcon = (paths: string, className = ''): string =>
  `<svg class="ico ${className}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;

// ---------- Formatters ----------
const dateFmt = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const timeFmt = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit' });
const relFmt = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
const numberFmt = new Intl.NumberFormat('es-MX');
const moneyFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

const valid = (value: string): Date | null => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const fmtDate = (value: string): string => {
  const d = valid(value);
  return d ? dateFmt.format(d) : '—';
};
export const fmtDateTime = (value: string): string => {
  const d = valid(value);
  return d ? dateTimeFmt.format(d) : '—';
};
export const fmtTime = (value: string): string => {
  const d = valid(value);
  return d ? timeFmt.format(d) : '';
};
export const fmtNumber = (value: number): string => numberFmt.format(value);
export const fmtMoney = (value: number): string => moneyFmt.format(value);

/** "hace 3 horas"; older than a week falls back to the date. */
export function timeAgo(value: string): string {
  const d = valid(value);
  if (!d) return '—';
  const seconds = Math.round((d.getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'hace un momento';
  if (abs < 3600) return relFmt.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relFmt.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86400) return relFmt.format(Math.round(seconds / 86400), 'day');
  return dateFmt.format(d);
}

export const initials = (text: string): string =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('') || '·';

export const slugify = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** The API stores some lists as JSON strings and returns others as arrays. */
export function parseList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    // Not JSON: treat as a comma-separated list
  }
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** wa.me link; 10-digit Mexican numbers get the country code. */
export function whatsappUrl(phone: string, text = ''): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 10) digits = `52${digits}`;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void {
  let timer: number | undefined;
  return (...args: A) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), ms);
  };
}

/** Case- and accent-insensitive "contains". */
const fold = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
export const matches = (query: string, ...fields: unknown[]): boolean => {
  const q = fold(query.trim());
  if (!q) return true;
  return fields.some((field) => fold(String(field ?? '')).includes(q));
};

// ---------- Building blocks ----------
export const badge = (label: string, tone: Tone = 'neutral', plain = false): string =>
  `<span class="badge badge--${tone}${plain ? ' badge--plain' : ''}">${esc(label)}</span>`;

export const statusBadge = (def: StatusDef): string => badge(def.label, def.tone);

export function emptyState(iconName: string, title: string, text = '', action = ''): string {
  return `<div class="empty">${icon(iconName)}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
}

export function errorState(message: string, retryAction: string): string {
  return `<div class="empty empty--error" role="alert">${icon('alert')}<h3>No se pudo cargar la información</h3><p>${esc(
    message,
  )}</p><button type="button" class="btn btn--ghost btn--sm" data-action="${esc(retryAction)}">${icon(
    'refresh',
    'ico--sm',
  )}Reintentar</button></div>`;
}

export function skeletonRows(count = 5): string {
  return Array.from(
    { length: count },
    (_, i) =>
      `<div class="skeleton-row" aria-hidden="true"><span class="skeleton" style="width:${38 - (i % 3) * 6}%"></span><span class="skeleton" style="width:${22 + (i % 2) * 8}%"></span><span class="skeleton" style="width:12%"></span></div>`,
  ).join('');
}

export const options = (items: Array<[value: string, label: string]>, selected: string): string =>
  items
    .map(([value, label]) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`)
    .join('');

// ---------- Toasts ----------
type ToastType = 'success' | 'error' | 'info';

/** Toasts live in the top-most open dialog so they are never hidden behind it. */
function toastHost(): HTMLElement {
  const host = qs('#toasts');
  const openDialogs = qsa<HTMLDialogElement>('dialog[open]');
  const parent = openDialogs[openDialogs.length - 1] ?? document.body;
  if (host.parentElement !== parent) parent.appendChild(host);
  return host;
}

export function toast(message: string, type: ToastType = 'success'): void {
  const host = toastHost();
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${icon(type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check-circle')}<span>${esc(message)}</span>`;
  host.appendChild(el);
  const remove = () => {
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 250);
  };
  window.setTimeout(remove, type === 'error' ? 7000 : 4000);
  el.addEventListener('click', remove);
}

// ---------- Confirm ----------
interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const dialog = qs<HTMLDialogElement>('#confirm');
  const { title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false } = options;
  dialog.innerHTML = `
    <form method="dialog" class="panel">
      <div class="modal__body">
        <h2 id="confirm-title">${esc(title)}</h2>
        <p>${esc(message)}</p>
      </div>
      <div class="panel__foot">
        <button type="submit" value="cancel" class="btn btn--ghost">${esc(cancelLabel)}</button>
        <button type="submit" value="ok" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" autofocus>${esc(confirmLabel)}</button>
      </div>
    </form>`;
  dialog.returnValue = 'cancel';
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        const host = qs('#toasts');
        if (dialog.contains(host)) toastHost();
        resolve(dialog.returnValue === 'ok');
      },
      { once: true },
    );
    dialog.showModal();
  });
}

// ---------- Panels (drawer / editor dialogs) ----------
export interface PanelHandle {
  root: HTMLElement;
  /** Closes without asking, even with unsaved changes. */
  close(): void;
  /** True while this handle's content is the one shown in the dialog. */
  readonly isOpen: boolean;
}

interface PanelOptions {
  /** Unsaved changes: closing asks for confirmation first. */
  isDirty?: () => boolean;
  onClose?: () => void;
}

const activePanels = new WeakMap<HTMLDialogElement, { requestClose(): void; dispose(): void }>();

/**
 * Shows `html` in one of the page's <dialog> elements. Closes with the
 * [data-close] buttons, Escape or a click on the backdrop.
 */
export function openPanel(dialog: HTMLDialogElement, html: string, options: PanelOptions = {}): PanelHandle {
  activePanels.get(dialog)?.dispose();
  const controller = new AbortController();
  const { signal } = controller;
  let open = true;

  dialog.innerHTML = html;
  const root = dialog.firstElementChild as HTMLElement;

  const dispose = () => {
    if (!open) return;
    open = false;
    controller.abort();
    activePanels.delete(dialog);
    const host = qs('#toasts');
    if (dialog.contains(host)) document.body.appendChild(host);
    if (dialog.open) dialog.close();
    dialog.innerHTML = '';
    options.onClose?.();
  };

  let asking = false;
  const requestClose = async () => {
    if (asking) return;
    if (options.isDirty?.()) {
      asking = true;
      const discard = await confirmDialog({
        title: '¿Descartar los cambios?',
        message: 'Tienes cambios sin guardar. Si cierras ahora se perderán.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir editando',
        danger: true,
      });
      asking = false;
      if (!discard) return;
    }
    dispose();
  };

  dialog.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      void requestClose();
    },
    { signal },
  );
  // A click that starts and ends on the dialog itself is a click on the backdrop
  let pressedOnBackdrop = false;
  dialog.addEventListener('mousedown', (event) => (pressedOnBackdrop = event.target === dialog), { signal });
  dialog.addEventListener(
    'click',
    (event) => {
      if (event.target === dialog && pressedOnBackdrop) void requestClose();
      else if ((event.target as Element).closest('[data-close]')) void requestClose();
    },
    { signal },
  );

  activePanels.set(dialog, { requestClose: () => void requestClose(), dispose });
  if (!dialog.open) dialog.showModal();

  return {
    root,
    close: dispose,
    get isOpen() {
      return open;
    },
  };
}

/** Closes every open panel without asking (used when the session ends). */
export function closeAllPanels(): void {
  for (const dialog of qsa<HTMLDialogElement>('dialog')) {
    const panel = activePanels.get(dialog);
    if (panel) panel.dispose();
    else if (dialog.open) dialog.close();
  }
}

/** Puts a button in its busy state; returns a function that restores it. */
export function busy(button: HTMLButtonElement, label = 'Guardando…'): () => void {
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `<span class="spinner"></span>${esc(label)}`;
  return () => {
    button.disabled = false;
    button.innerHTML = original;
  };
}

// ---------- CSV ----------
export function downloadCsv(filename: string, header: string[], rows: unknown[][]): void {
  const cell = (value: unknown) => {
    let text = String(value ?? '');
    // Neutralise spreadsheet formulas in user-submitted text
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string, label = 'Copiado al portapapeles'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    toast('No se pudo copiar. Selecciona el texto y cópialo manualmente.', 'error');
  }
}
