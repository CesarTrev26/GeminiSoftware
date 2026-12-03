// Building blocks for the HTML emails, in the website's look: a dark hero like
// the home page (glow, dot grid, eyebrow pill, light headline with a colored
// part, pill buttons), a light "paper" section with white cards, and a dark
// footer.
//
// Email clients are not browsers: the layout is tables, every style is inline,
// colors are solid hex with gradients as an extra layer, and images (logo,
// hero backgrounds) are PNG/JPG served by the website from /img/email/.
//
// Phones: columns are inline-blocks with a max-width, so they wrap on a narrow
// screen by themselves; the media query only polishes that. Some apps drop
// <style> (the Gmail app with a non-Google account), so the layout must work
// without it. Outlook for Windows gets the same columns through [if mso]
// tables; it ignores gradients, rounded corners and background images and
// shows the solid colors.
//
// Dark mode, per app:
// - Apple Mail, Outlook (web, new, Mac, phones) and Samsung Mail use the
//   `prefers-color-scheme: dark` block: the paper section and its cards turn
//   into the site's dark surfaces. Every light surface has a class there.
// - Gmail on Android darkens light areas by itself and keeps dark ones.
// - Gmail on iPhone recolors everything but leaves images and gradients
//   alone, so white text over the hero image would turn dark. keepLight()
//   wraps that text in two blend layers that only Gmail sees (`u + .body`):
//   the math cancels Gmail's inversion and white stays white. Dark areas that
//   carry protected text use translucent or gradient backgrounds, never an
//   opaque color Gmail could turn light underneath.
//   (Technique: Rémi Parmentier, "Fixing Gmail's dark mode issues with CSS
//   blend modes", 2021.)
//
// Every value that comes from a visitor must go through escapeHtml. The
// helpers below escape for you, except where a parameter says it takes HTML.
import { config } from '../config';
import { escapeHtml, whatsappNumber } from '../utils/text';

const FONT = "Montserrat, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FONT_DISPLAY = `'Montserrat Alternates', ${FONT}`;

/** The site's palette (gemini-astro/src/styles/global.css) */
const COLOR = {
  canvas: '#010918',
  hero: '#01102b',
  heroEdge: '#1b2b4d',
  heroLine: '#26365a',
  paper: '#eef2f8',
  cardLine: '#dde5f0',
  rowLine: '#edf1f7',
  heading: '#01183d',
  ink: '#0b1b3a',
  muted: '#55647d',
  link: '#0a5cff',
  onDarkMuted: '#b4bdcc',
  onDarkSoft: '#8d9ab3',
};

/** The same surfaces in dark mode (the site's dark theme) */
const DARK = {
  paper: '#07122a',
  card: '#0c1a36',
  cardLine: '#1f3058',
  rowLine: '#1a2a4a',
  text: '#e9eefb',
  body: '#d3dbea',
  muted: '#9aa7bf',
  link: '#7db3ff',
  dot: '#4d94ff',
};

/** Content width inside the hero and the paper section (600 - borders - padding) */
const INNER = 526;

export type Accent = 'brand' | 'hot' | 'warm';

const ACCENTS: Record<Accent, { highlight: string; dot: string; bar: [string, string] }> = {
  brand: { highlight: '#00d3ff', dot: '#00d3ff', bar: ['#00d3ff', '#0a5cff'] },
  hot: { highlight: '#ff9b7a', dot: '#ff7a59', bar: ['#ffb199', '#ff5a36'] },
  warm: { highlight: '#ffc94a', dot: '#fab219', bar: ['#ffe08a', '#f59e0b'] },
};

const asset = (file: string) => `${config.siteUrl}/img/email/${file}`;
const siteHost = () => config.siteUrl.replace(/^https?:\/\//, '');

/** Keeps light text light in Gmail for iPhone's dark mode (see the top of this file). */
function keepLight(html: string, inline = false): string {
  const tag = inline ? 'span' : 'div';
  const style = inline ? ' style="display:inline-block;"' : '';
  return `<${tag} class="gm-blend-screen"${style}><${tag} class="gm-blend-diff"${style}>${html}</${tag}></${tag}>`;
}

/** Headline: plain parts in white, `{ accent }` parts in the accent color. */
export type Headline = Array<string | { accent: string }>;

interface LayoutOptions {
  /** Shown in the inbox preview line */
  preheader: string;
  /** Small pill above the headline */
  eyebrow: string;
  title: Headline;
  /** Paragraph under the headline */
  lead?: string;
  accent?: Accent;
  /** Already-escaped HTML under the lead: stats(), actions() */
  hero?: string;
  /** Already-escaped HTML for the light section: card(), note() */
  body: string;
  /** The team gets links to the admin; visitors get the company's contact details */
  audience: 'team' | 'visitor';
  footerNote?: string;
}

const plainTitle = (title: Headline) => title.map((part) => (typeof part === 'string' ? part : part.accent)).join('');

function eyebrow(text: string, accent: Accent): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
<tr><td style="padding:7px 14px 7px 12px;border-radius:999px;background-color:rgba(255,255,255,0.06);border:1px solid ${COLOR.heroLine};font-family:${FONT};font-size:11px;line-height:14px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#c9d1de;"><span style="display:inline-block;width:7px;height:7px;margin:0 9px 1px 0;border-radius:50%;background-color:${ACCENTS[accent].dot};background-image:linear-gradient(${ACCENTS[accent].dot},${ACCENTS[accent].dot});vertical-align:middle;"></span>${keepLight(escapeHtml(text), true)}</td></tr>
</table>`;
}

function headline(title: Headline, accent: Accent): string {
  const html = title
    .map((part) =>
      typeof part === 'string' ? escapeHtml(part) : `<span style="color:${ACCENTS[accent].highlight};">${escapeHtml(part.accent)}</span>`,
    )
    .join('');
  return `<h1 class="gm-h1" style="margin:22px 0 0;font-family:${FONT_DISPLAY};font-size:34px;line-height:41px;font-weight:300;letter-spacing:-0.02em;color:#ffffff;">${html}</h1>`;
}

function footer(audience: LayoutOptions['audience'], note: string): string {
  const footerLink = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" target="_blank" style="color:#7fdcff;text-decoration:none;white-space:nowrap;">${escapeHtml(label)}</a>`;
  // Plain spaces around the dot: on a phone the line wraps between links
  const dot = ` <span style="color:#3a4a68;">&nbsp;·&nbsp;</span> `;
  const links =
    audience === 'team'
      ? [footerLink(config.adminUrl, 'Panel'), footerLink(config.siteUrl, siteHost())]
      : [
          footerLink(`https://wa.me/${whatsappNumber(config.company.whatsapp)}`, `WhatsApp ${config.company.whatsapp}`),
          footerLink(`mailto:${config.company.email}`, config.company.email),
          footerLink(config.siteUrl, siteHost()),
        ];
  return `<img src="${asset('logo-mark.png')}" width="36" height="36" alt="" style="display:block;margin:0 auto 14px;width:36px;height:36px;border:0;">
<div style="font-family:${FONT};font-size:13px;line-height:18px;font-weight:600;color:#ffffff;">Gemini Software</div>
<div style="margin:4px 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:${COLOR.onDarkSoft};">${
    audience === 'team' ? 'Desarrollo de software, sitios web y apps' : `Desarrollo de software, sitios web y apps · ${escapeHtml(config.company.city)}`
  }</div>
<div style="margin:14px 0 0;font-family:${FONT};font-size:12px;line-height:20px;">${links.join(dot)}</div>
<div style="margin:16px 0 0;font-family:${FONT};font-size:11px;line-height:17px;color:#66748e;">${escapeHtml(note)}</div>`;
}

/** Phone layout. Clients that drop it still get a layout that fits. */
const PHONE_CSS = `@media only screen and (max-width:620px){
.gm-outer{padding:16px 10px 32px !important;}
.gm-px{padding-left:22px !important;padding-right:22px !important;}
.gm-hero{padding-top:30px !important;padding-bottom:24px !important;}
.gm-h1{font-size:28px !important;line-height:35px !important;}
.gm-lead{font-size:15px !important;line-height:24px !important;}
.gm-stat{display:block !important;max-width:none !important;}
.gm-stat-next{border-top:1px solid ${COLOR.heroLine} !important;}
.gm-card{padding:18px 18px 14px !important;}
.gm-label{display:block !important;width:auto !important;padding:12px 0 2px !important;}
.gm-value{display:block !important;max-width:none !important;padding:0 0 12px !important;}
}`;

/** Apple Mail, Outlook, Samsung Mail. Every light surface and dark text has a rule here. */
const DARK_CSS = `@media (prefers-color-scheme: dark){
.gm-paper{background-color:${DARK.paper} !important;}
.gm-card-bg{background-color:${DARK.card} !important;border-color:${DARK.cardLine} !important;}
.gm-card-title,.gm-value,.gm-step-title{color:${DARK.text} !important;}
.gm-label,.gm-note,.gm-caption,.gm-step-text{color:${DARK.muted} !important;}
.gm-row{border-color:${DARK.rowLine} !important;}
.gm-link{color:${DARK.link} !important;}
.gm-quote,.gm-p{color:${DARK.body} !important;}
.gm-bubble{background-color:#13284f !important;color:${DARK.text} !important;}
.gm-chip{background-color:#10264d !important;border-color:#24427a !important;color:#a6ecff !important;}
.gm-dot{background-color:${DARK.dot} !important;}
.gm-btn-light{background-color:${DARK.card} !important;border-color:#2a3d66 !important;color:${DARK.text} !important;}
}`;

/** Only Gmail matches `u + .body` (it wraps the body in a div after a <u>). */
const GMAIL_CSS = `u + .body .gm-blend-screen{background:#000000;mix-blend-mode:screen;}
u + .body .gm-blend-diff{background:#000000;mix-blend-mode:difference;}`;

export function layout({ preheader, eyebrow: eyebrowText, title, lead, accent = 'brand', hero = '', body, audience, footerNote }: LayoutOptions): string {
  const corner =
    audience === 'team'
      ? `<a href="${escapeHtml(config.adminUrl)}" target="_blank" style="color:${COLOR.onDarkSoft};text-decoration:none;">Abrir el panel&nbsp;&rarr;</a>`
      : `<a href="${escapeHtml(config.siteUrl)}" target="_blank" style="color:${COLOR.onDarkSoft};text-decoration:none;">${escapeHtml(siteHost())}&nbsp;&rarr;</a>`;
  const note =
    footerNote ?? (audience === 'team' ? 'Alerta automática del sitio' : `Recibiste este correo porque nos escribiste desde ${siteHost()}.`);
  const heroImage = asset(`hero-${accent}.jpg`);
  const darkSolid = `background-color:${COLOR.hero};background-image:linear-gradient(${COLOR.hero},${COLOR.hero});`;

  // Each concern in its own <style>: a client that rejects one rule drops
  // only that block
  return `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(plainTitle(title))}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>body,table,td,a,h1,p,div,span{font-family:Arial,Helvetica,sans-serif !important;}</style><![endif]-->
<!--[if !mso]><!--><link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&family=Montserrat+Alternates:wght@300;500&display=swap" rel="stylesheet"><!--<![endif]-->
<style>
:root{color-scheme:light dark;supported-color-schemes:light dark;}
body{margin:0 !important;padding:0 !important;width:100% !important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table{border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;}
</style>
<style>
${PHONE_CSS}
</style>
<style>
${DARK_CSS}
</style>
<style>
${GMAIL_CSS}
</style>
<style>a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important;}</style>
</head>
<body class="body" style="margin:0;padding:0;background-color:${COLOR.canvas};" bgcolor="${COLOR.canvas}">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.canvas}" style="background-color:${COLOR.canvas};">
<tr><td align="center" class="gm-outer" style="padding:32px 16px 44px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
<tr><td style="padding:0 0 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td align="left" valign="middle"><a href="${escapeHtml(config.siteUrl)}" target="_blank" style="text-decoration:none;"><img src="${asset('logo-white.png')}" width="156" height="49" alt="Gemini Software" style="display:block;width:156px;height:auto;border:0;border-radius:8px;font-family:${FONT};font-size:16px;font-weight:600;color:#ffffff;"></a></td>
    <td align="right" valign="middle" style="padding:0 6px 0 0;font-family:${FONT};font-size:12px;line-height:16px;">${corner}</td>
  </tr></table>
</td></tr>
<tr><td>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.hero}" style="border-collapse:separate;${darkSolid}border:1px solid ${COLOR.heroEdge};border-radius:24px;">
    <tr><td class="gm-px gm-hero" background="${heroImage}" valign="top" style="padding:40px 36px 30px;border-radius:23px 23px 0 0;background-image:url('${heroImage}');background-position:center top;background-size:cover;background-repeat:no-repeat;">
      ${eyebrow(eyebrowText, accent)}
      ${keepLight(
        headline(title, accent) +
          (lead ? `<p class="gm-lead" style="margin:14px 0 0;font-family:${FONT};font-size:16px;line-height:26px;color:${COLOR.onDarkMuted};">${escapeHtml(lead)}</p>` : ''),
      )}
      ${hero}
    </td></tr>
    <tr><td height="1" style="height:1px;font-size:0;line-height:0;background-color:#0a5cff;background-image:linear-gradient(90deg,${COLOR.hero} 0%,${ACCENTS[accent].dot} 50%,${COLOR.hero} 100%);">&nbsp;</td></tr>
    <tr><td class="gm-px gm-paper" bgcolor="${COLOR.paper}" style="padding:32px 36px 30px;border-radius:0 0 23px 23px;background-color:${COLOR.paper};">
      ${body}
    </td></tr>
  </table>
</td></tr>
<tr><td class="gm-px" align="center" style="padding:32px 24px 0;text-align:center;">
  ${footer(audience, note)}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

// ---------- Hero parts ----------

export type ButtonStyle = 'primary' | 'whatsapp' | 'ghost' | 'light';

// Gradient buttons keep their color in every dark mode, so their label is
// protected; ghost and light ones have a solid color that Gmail recolors
// together with the label.
const BUTTON_STYLES: Record<ButtonStyle, string> = {
  primary: 'background-color:#0a5cff;background-image:linear-gradient(135deg,#00d3ff 0%,#0a5cff 60%,#003799 100%);border:1px solid #0a5cff;color:#ffffff;',
  whatsapp: 'background-color:#128c7e;background-image:linear-gradient(135deg,#25d366 0%,#128c7e 75%);border:1px solid #128c7e;color:#ffffff;',
  ghost: 'background-color:#0f1e3d;border:1px solid #33425f;color:#ffffff;',
  light: `background-color:#ffffff;border:1px solid #c9d4e5;color:${COLOR.heading};`,
};

/** A pill button. `ghost` is for the dark hero, `light` for the paper section. */
export function button(href: string, label: string, style: ButtonStyle = 'primary'): string {
  const text = `${escapeHtml(label)}${style === 'primary' ? '&nbsp;&nbsp;&rarr;' : ''}`;
  const gradient = style === 'primary' || style === 'whatsapp';
  return `<a href="${escapeHtml(href)}" target="_blank"${style === 'light' ? ' class="gm-btn-light"' : ''} style="display:inline-block;margin:0 6px 10px 0;padding:13px 20px;border-radius:999px;${BUTTON_STYLES[style]}font-family:${FONT};font-size:14px;line-height:18px;font-weight:600;text-decoration:none;white-space:nowrap;">${gradient ? keepLight(text, true) : text}</a>`;
}

/** A row of buttons; empty strings are skipped. */
export function actions(...items: string[]): string {
  const html = items.filter(Boolean).join('');
  return html ? `<div style="margin:28px 0 0;">${html}</div>` : '';
}

export interface Stat {
  label: string;
  value: string | number | null | undefined;
  /** `value` is already-escaped HTML */
  html?: boolean;
  /** 0-100: draws a bar under the value */
  meter?: number;
}

/** A glass strip of 2-3 key facts, for the hero. The facts wrap on a narrow screen. */
export function stats(items: Stat[], accent: Accent = 'brand'): string {
  const visible = items.filter((item) => item.value !== null && item.value !== undefined && item.value !== '');
  if (!visible.length) return '';
  // Panel border (2) and padding (10) come off the hero's width
  const max = Math.floor((INNER - 12) / visible.length);
  const tiles = visible.map((item, index) => {
    const value = item.html ? String(item.value) : escapeHtml(item.value);
    const meter =
      typeof item.meter === 'number'
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 0;border-collapse:separate;background-color:rgba(255,255,255,0.12);border-radius:999px;"><tr><td width="${Math.min(Math.max(Math.round(item.meter), 2), 100)}%" height="6" style="height:6px;font-size:0;line-height:0;border-radius:999px;background-color:${ACCENTS[accent].bar[1]};background-image:linear-gradient(90deg,${ACCENTS[accent].bar[0]},${ACCENTS[accent].bar[1]});">&nbsp;</td><td height="6" style="height:6px;font-size:0;line-height:0;">&nbsp;</td></tr></table>`
        : '';
    const tile = `<div class="gm-stat${index ? ' gm-stat-next' : ''}" style="display:inline-block;vertical-align:top;width:100%;max-width:${max}px;">
<div style="padding:12px 14px;">${keepLight(`<div style="font-family:${FONT};font-size:10px;line-height:14px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:${COLOR.onDarkSoft};">${escapeHtml(item.label)}</div>
<div style="margin:6px 0 0;font-family:${FONT};font-size:16px;line-height:22px;font-weight:600;color:#ffffff;word-break:break-word;">${value}</div>`)}${meter}</div>
</div>`;
    return index ? `<!--[if mso]></td><td width="${max}" valign="top"><![endif]-->${tile}` : tile;
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;border-collapse:separate;background-color:rgba(255,255,255,0.05);border:1px solid ${COLOR.heroLine};border-radius:16px;">
<tr><td style="padding:5px;font-size:0;line-height:0;">
<!--[if mso]><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="${max}" valign="top"><![endif]-->${tiles.join('')}<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>`;
}

// ---------- Body parts ----------

/** A white card with a small uppercase title. `inner` must already be escaped. */
export function card(title: string, inner: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" class="gm-card-bg" style="margin:0 0 16px;border-collapse:separate;background-color:#ffffff;border:1px solid ${COLOR.cardLine};border-radius:16px;">
<tr><td class="gm-card" style="padding:22px 24px 18px;">
<div class="gm-card-title" style="margin:0 0 12px;font-family:${FONT};font-size:11px;line-height:14px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${COLOR.heading};"><span class="gm-dot" style="display:inline-block;width:7px;height:7px;margin:0 9px 1px 0;border-radius:50%;background-color:${COLOR.link};vertical-align:middle;"></span>${escapeHtml(title)}</div>
${inner}
</td></tr>
</table>`;
}

/** [label, value, value is HTML?]. Rows with an empty value are skipped. */
export type Row = [label: string, value: string | number | null | undefined, html?: boolean];

// Card width (INNER) minus its border (2) and padding (48)
const LABEL_WIDTH = 148;
const VALUE_WIDTH = INNER - 50 - LABEL_WIDTH - 8;

/** Label/value rows, like a spec sheet. On a narrow screen the value goes under its label. */
export function rows(items: Row[]): string {
  const visible = items.filter(([, value]) => value !== null && value !== undefined && value !== '');
  if (!visible.length) return '';
  return visible
    .map(([label, value, isHtml], index) => {
      const line = index ? `border-top:1px solid ${COLOR.rowLine};` : '';
      return `<div class="gm-row" style="${line}font-size:0;line-height:0;">
<!--[if mso]><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="${LABEL_WIDTH}" valign="top"><![endif]--><div class="gm-label" style="display:inline-block;vertical-align:top;width:${LABEL_WIDTH}px;padding:13px 0 0;font-family:${FONT};font-size:11px;line-height:18px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${COLOR.muted};">${escapeHtml(label)}</div><!--[if mso]></td><td valign="top"><![endif]--><div class="gm-value" style="display:inline-block;vertical-align:top;width:100%;max-width:${VALUE_WIDTH}px;padding:11px 0;font-family:${FONT};font-size:15px;line-height:22px;font-weight:600;color:${COLOR.ink};word-break:break-word;${isHtml ? '' : 'white-space:pre-wrap;'}">${isHtml ? value : escapeHtml(value)}</div><!--[if mso]></td></tr></table><![endif]-->
</div>`;
    })
    .join('');
}

/** A visitor's text, with its line breaks. */
export function quote(text: string): string {
  return `<div class="gm-quote" style="padding:2px 0 2px 18px;border-left:3px solid #00d3ff;font-family:${FONT};font-size:15px;line-height:25px;color:#1c2b48;white-space:pre-wrap;word-break:break-word;">${escapeHtml(text)}</div>`;
}

/** A chat message bubble with a caption under it. */
export function bubble(text: string, caption: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="gm-bubble" style="padding:14px 18px;border-radius:18px 18px 18px 6px;background-color:#e8f0ff;font-family:${FONT};font-size:15px;line-height:24px;color:${COLOR.ink};white-space:pre-wrap;word-break:break-word;">${escapeHtml(text)}</td></tr></table>
<div class="gm-caption" style="margin:8px 0 2px 4px;font-family:${FONT};font-size:12px;line-height:16px;color:${COLOR.muted};">${escapeHtml(caption)}</div>`;
}

export function chips(items: string[]): string {
  return `<div style="margin:2px 0 0;">${items
    .map(
      (item) =>
        `<span class="gm-chip" style="display:inline-block;margin:0 6px 8px 0;padding:6px 12px;border-radius:999px;background-color:#eaf1ff;border:1px solid #d3e1fb;font-family:${FONT};font-size:12px;line-height:16px;font-weight:600;color:#0a3a9e;">${escapeHtml(item)}</span>`,
    )
    .join('')}</div>`;
}

/** Numbered steps: [title, text]. */
export function steps(items: Array<[string, string]>): string {
  const html = items.map(
    ([title, text], index) => `<tr>
<td width="44" valign="top" style="padding:${index ? '14px' : '2px'} 0 0;"><div style="width:30px;height:30px;border-radius:50%;background-color:#0a5cff;background-image:linear-gradient(135deg,#00d3ff 0%,#0a5cff 60%,#003799 100%);font-family:${FONT};font-size:13px;line-height:30px;font-weight:700;color:#ffffff;text-align:center;">${keepLight(String(index + 1), true)}</div></td>
<td valign="top" style="padding:${index ? '15px' : '3px'} 0 0;"><div class="gm-step-title" style="font-family:${FONT};font-size:15px;line-height:22px;font-weight:600;color:${COLOR.heading};">${escapeHtml(title)}</div><div class="gm-step-text" style="margin:2px 0 0;font-family:${FONT};font-size:14px;line-height:22px;color:${COLOR.muted};">${escapeHtml(text)}</div></td>
</tr>`,
  );
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 6px;">${html.join('')}</table>`;
}

/** A short paragraph inside a card. `html` is already-escaped markup. */
export const paragraph = (html: string) =>
  `<p class="gm-p" style="margin:0 0 12px;font-family:${FONT};font-size:15px;line-height:24px;color:#1c2b48;">${html}</p>`;

/** Small centered text under the cards. `html` is already-escaped markup. */
export const note = (html: string) =>
  `<p class="gm-note" style="margin:8px 0 0;font-family:${FONT};font-size:12px;line-height:19px;color:${COLOR.muted};text-align:center;">${html}</p>`;

/** A link in the light section. */
export const link = (href: string, label: string) =>
  `<a href="${escapeHtml(href)}" class="gm-link" style="color:${COLOR.link};text-decoration:none;">${escapeHtml(label)}</a>`;

/** Links on the dark hero are white; in the light section they use link(). */
export const mailto = (email: string, onDark = false) =>
  onDark ? `<a href="mailto:${escapeHtml(email)}" style="color:#ffffff;text-decoration:none;">${escapeHtml(email)}</a>` : link(`mailto:${email}`, email);
export const tel = (phone: string, onDark = false) => {
  const href = `tel:${phone.replace(/[^\d+]/g, '')}`;
  return onDark ? `<a href="${escapeHtml(href)}" style="color:#ffffff;text-decoration:none;">${escapeHtml(phone)}</a>` : link(href, phone);
};

export const formatDateTime = (date = new Date()) =>
  date.toLocaleString('es-MX', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Monterrey' });
