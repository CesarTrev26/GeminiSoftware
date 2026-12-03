import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bubble, button, card, chips, layout, mailto, note, paragraph, quote, rows, stats, steps, tel } from './emailTemplates';

const evil = '<img src=x onerror=alert(1)>';
const escaped = '&lt;img src=x onerror=alert(1)&gt;';

test('visitor text is escaped wherever an email can show it', () => {
  const html = layout({
    preheader: evil,
    eyebrow: evil,
    title: ['Nuevo mensaje de ', { accent: evil }],
    lead: evil,
    hero: stats([{ label: evil, value: evil }]) + button(`mailto:${evil}`, evil),
    body: [card(evil, rows([[evil, evil]])), quote(evil), bubble(evil, evil), chips([evil])].join(''),
    audience: 'team',
    footerNote: evil,
  });
  assert.ok(!html.includes('<img src=x'), 'raw visitor HTML reached the email');
  assert.ok(html.includes(escaped));
});

test('rows and stats without a value are left out', () => {
  assert.equal(rows([['Nombre', null], ['Correo', ''], ['Teléfono', undefined]]), '');
  assert.equal(stats([{ label: 'Puntuación', value: null }]), '');
  const html = rows([['Nombre', 'Ana'], ['Empresa', '']]);
  assert.match(html, /Nombre/);
  assert.doesNotMatch(html, /Empresa/);
});

test('every light surface and dark text in the paper section has a dark-mode rule', () => {
  const html = layout({
    preheader: 'p',
    eyebrow: 'e',
    title: ['t'],
    body: [
      card('Datos', rows([['Correo', mailto('a@example.test'), true], ['Teléfono', tel('8112345678'), true], ['Nota', 'texto']])),
      card('Mensaje', quote('hola') + bubble('hola', 'Ana') + chips(['Web']) + paragraph('p')),
      card('Pasos', steps([['Uno', 'texto']])),
      note('n'),
      button('https://example.test', 'Ir', 'light'),
    ].join(''),
    audience: 'visitor',
  });
  const darkCss = html.match(/@media \(prefers-color-scheme: dark\)\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const covered = new Set((darkCss.match(/\.gm-[\w-]+/g) ?? []).map((name) => name.slice(1)));
  const paper = html.slice(html.indexOf('gm-paper"'), html.indexOf('logo-mark.png'));

  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const missing: string[] = [];
  for (const tag of paper.match(/<[a-z]+\b[^>]*>/g) ?? []) {
    const style = tag.match(/style="([^"]*)"/)?.[1] ?? '';
    const text = style.match(/(?:^|;)color:(#[0-9a-f]{6})/i)?.[1];
    const background = style.match(/background-color:(#[0-9a-f]{6})/i)?.[1];
    const needsRule = (text && luminance(text) < 0.4) || (background && luminance(background) > 0.6);
    const classes = (tag.match(/class="([^"]*)"/)?.[1] ?? '').split(/\s+/);
    if (needsRule && !classes.some((name) => covered.has(name))) missing.push(tag.slice(0, 120));
  }
  assert.deepEqual(missing, []);
});

test('a button escapes its link', () => {
  assert.match(button('https://example.test/?a=1&b="2"', 'Ir'), /href="https:\/\/example\.test\/\?a=1&amp;b=&quot;2&quot;"/);
});
