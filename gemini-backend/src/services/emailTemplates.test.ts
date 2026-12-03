import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bubble, button, card, chips, layout, quote, rows, stats } from './emailTemplates';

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

test('a button escapes its link', () => {
  assert.match(button('https://example.test/?a=1&b="2"', 'Ir'), /href="https:\/\/example\.test\/\?a=1&amp;b=&quot;2&quot;"/);
});
