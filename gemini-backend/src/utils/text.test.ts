import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanString, escapeHtml, findEmail, findPhone, fold, isEmail, parseList, truncate, whatsappNumber } from './text';

test('escapeHtml neutralises markup and quotes', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml("O'Brien & Co"), 'O&#39;Brien &amp; Co');
  assert.equal(escapeHtml(null), '');
});

test('fold removes accents and case', () => {
  assert.equal(fold('  Aplicación Móvil '), 'aplicacion movil');
});

test('cleanString trims, caps length and drops control characters', () => {
  assert.equal(cleanString('  hola\u0007 mundo  ', 100), 'hola mundo');
  assert.equal(cleanString('abcdef', 3), 'abc');
  assert.equal(cleanString('   ', 10), undefined);
  assert.equal(cleanString(42, 10), undefined);
});

test('isEmail and findEmail', () => {
  assert.ok(isEmail('ana@example.com'));
  assert.ok(!isEmail('ana@example'));
  assert.ok(!isEmail('<ana@example.com>'));
  assert.equal(findEmail('mi correo es Ana.Perez+web@Example.com, gracias'), 'ana.perez+web@example.com');
  assert.equal(findEmail('sin correo'), undefined);
});

test('findPhone accepts common Mexican formats', () => {
  assert.equal(findPhone('llámame al 81 1234 5678 por favor'), '81 1234 5678');
  assert.equal(findPhone('+52 (81) 3660-0062'), '+52 (81) 3660-0062');
  assert.equal(findPhone('el año 2026'), undefined);
});

test('whatsappNumber adds the 52 prefix only to 10-digit numbers', () => {
  assert.equal(whatsappNumber('81 1234 5678'), '528112345678');
  assert.equal(whatsappNumber('+52 81 3660 0062'), '528136600062');
});

test('parseList reads JSON arrays and comma-separated text', () => {
  assert.deepEqual(parseList('["Logo","Colores"]'), ['Logo', 'Colores']);
  assert.deepEqual(parseList('Logo, Colores ,'), ['Logo', 'Colores']);
  assert.deepEqual(parseList(['a', ' b ']), ['a', 'b']);
  assert.deepEqual(parseList(null), []);
});

test('truncate cuts on a word boundary', () => {
  assert.equal(truncate('uno dos tres cuatro', 11), 'uno dos…');
  assert.equal(truncate('corto', 10), 'corto');
});
