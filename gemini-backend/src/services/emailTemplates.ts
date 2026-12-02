// Building blocks for the HTML emails. Every value that comes from a visitor
// must go through escapeHtml (or the helpers below, which escape for you).
import { escapeHtml } from '../utils/text';

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";

interface LayoutOptions {
  /** Shown in the inbox preview line */
  preheader: string;
  title: string;
  subtitle?: string;
  /** Header gradient */
  accent?: 'brand' | 'hot' | 'warm';
  /** Already-escaped HTML */
  body: string;
  footerNote?: string;
}

const GRADIENTS = {
  brand: 'linear-gradient(135deg, #01183D 0%, #003799 55%, #00D3FF 100%)',
  hot: 'linear-gradient(135deg, #b4230f 0%, #FF6B6B 55%, #FF8C42 100%)',
  warm: 'linear-gradient(135deg, #8a5a00 0%, #F59E0B 60%, #FFC107 100%)',
};
const SOLID = { brand: '#003799', hot: '#c2410c', warm: '#b45309' };

export function layout({ preheader, title, subtitle, accent = 'brand', body, footerNote }: LayoutOptions): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f0f4f8;font-family:${FONT};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f0f4f8">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 4px 20px rgba(0,55,153,0.08);">
          <tr>
            <td bgcolor="${SOLID[accent]}" style="background:${GRADIENTS[accent]};background-color:${SOLID[accent]};padding:32px 24px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:24px;line-height:1.25;font-weight:700;">${escapeHtml(title)}</h1>
              ${subtitle ? `<p style="margin:8px 0 0;color:rgba(255,255,255,0.92);font-size:14px;line-height:1.5;">${escapeHtml(subtitle)}</p>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px;color:#1f2937;font-size:14px;line-height:1.6;">
              ${body}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8f9fb;border-top:1px solid #e8eef8;padding:16px 24px;text-align:center;">
              <p style="margin:0;color:#01183D;font-size:13px;font-weight:600;">Gemini Software</p>
              <p style="margin:4px 0 0;color:#6b7280;font-size:12px;">${escapeHtml(footerNote ?? 'Desarrollo de software y sitios web profesionales')}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** A titled card. `inner` must already be escaped. */
export function box(title: string, inner: string, accentColor = '#00D3FF'): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;background-color:#f8f9ff;border-radius:10px;border-left:4px solid ${accentColor};">
  <tr><td style="padding:18px 18px;">
    <h2 style="margin:0 0 12px;color:#01183D;font-size:15px;line-height:1.3;font-weight:700;">${escapeHtml(title)}</h2>
    ${inner}
  </td></tr>
</table>`;
}

/** Label + value row. Pass `html: true` when value is already escaped markup. */
export function field(label: string, value: string | number | null | undefined, html = false): string {
  if (value === null || value === undefined || value === '') return '';
  return `<div style="margin:0 0 10px;">
    <div style="color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;margin:0 0 2px;">${escapeHtml(label)}</div>
    <div style="color:#01183D;font-size:15px;font-weight:600;line-height:1.45;">${html ? value : escapeHtml(value)}</div>
  </div>`;
}

export function quote(text: string): string {
  return `<div style="background-color:#ffffff;border:1px solid #e8eef8;border-left:3px solid #003799;border-radius:8px;padding:12px 14px;color:#374151;white-space:pre-wrap;">${escapeHtml(text)}</div>`;
}

export function chips(items: string[]): string {
  return items
    .map(
      (item) =>
        `<span style="display:inline-block;margin:0 6px 6px 0;padding:3px 10px;border-radius:12px;background-color:#e8f4ff;color:#01183D;font-size:12px;font-weight:600;">${escapeHtml(item)}</span>`,
    )
    .join('');
}

export function button(href: string, label: string, color = '#003799'): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;margin:4px;padding:12px 22px;border-radius:8px;background-color:${color};color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;">${escapeHtml(label)}</a>`;
}

export function buttons(...items: string[]): string {
  const html = items.filter(Boolean).join('');
  return html ? `<div style="text-align:center;margin:20px 0 4px;">${html}</div>` : '';
}

export const mailto = (email: string) => `<a href="mailto:${escapeHtml(email)}" style="color:#003799;text-decoration:none;">${escapeHtml(email)}</a>`;
export const tel = (phone: string) => `<a href="tel:${escapeHtml(phone.replace(/[^\d+]/g, ''))}" style="color:#003799;text-decoration:none;">${escapeHtml(phone)}</a>`;

export const formatDateTime = (date = new Date()) =>
  date.toLocaleString('es-MX', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Monterrey' });
