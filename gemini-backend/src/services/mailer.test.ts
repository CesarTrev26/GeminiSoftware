// The Resend path of the mailer, against a local stand-in for api.resend.com
// (nothing leaves this machine). Each test file runs in its own process, so
// the environment set here is what the config module reads.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

interface Received {
  method?: string;
  url?: string;
  auth?: string;
  body: Record<string, unknown> | null;
}

let server: Server;
let received: Received[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { id: 'email-1' } };
let mailer: typeof import('./mailer');

before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
      res.writeHead(reply.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.RESEND_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.EMAIL_FROM = 'Gemini Software <contact@geminisoftware.mx>';
  mailer = await import('./mailer');
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

const mail = { to: ['equipo@example.test', 'otro@example.test'], subject: 'Prueba', html: '<p>Hola</p>', replyTo: 'visitante@example.test' };

test('sends through Resend with the From address and reply-to', async () => {
  received = [];
  reply = { status: 200, body: { id: 'email-1' } };
  assert.equal(mailer.mailStatus.provider, 'resend');
  assert.equal(await mailer.sendMail(mail), true);
  const [request] = received;
  assert.equal(request.method, 'POST');
  assert.equal(request.url, '/emails');
  assert.equal(request.auth, 'Bearer re_test_key');
  assert.deepEqual(request.body, {
    from: 'Gemini Software <contact@geminisoftware.mx>',
    to: ['equipo@example.test', 'otro@example.test'],
    subject: 'Prueba',
    html: '<p>Hola</p>',
    reply_to: 'visitante@example.test',
  });
  assert.ok(mailer.mailStatus.lastSentAt);
});

test('a Resend error is reported, not thrown', async () => {
  reply = { status: 403, body: { statusCode: 403, name: 'validation_error', message: 'The geminisoftware.mx domain is not verified.' } };
  assert.equal(await mailer.sendMail(mail), false);
  assert.match(mailer.mailStatus.lastError ?? '', /validation_error: The geminisoftware\.mx domain is not verified\. \(HTTP 403\)/);
});

test('"Probar correo" checks the key and the From domain without sending', async () => {
  received = [];
  reply = { status: 200, body: { object: 'list', data: [{ name: 'geminisoftware.mx', status: 'verified' }] } };
  assert.deepEqual(await mailer.verifyMail(), { ok: true });
  assert.equal(received[0].method, 'GET');
  assert.equal(received[0].url, '/domains');

  reply = { status: 200, body: { object: 'list', data: [{ name: 'geminisoftware.mx', status: 'pending' }] } };
  assert.match((await mailer.verifyMail()).error ?? '', /no está verificado.*pending/);

  reply = { status: 200, body: { object: 'list', data: [] } };
  assert.match((await mailer.verifyMail()).error ?? '', /no está agregado/);

  // A sending-only key cannot list domains: the key itself is fine
  reply = { status: 401, body: { statusCode: 401, name: 'restricted_api_key', message: 'This API key is restricted to only send emails' } };
  assert.deepEqual(await mailer.verifyMail(), { ok: true });

  reply = { status: 401, body: { statusCode: 401, name: 'validation_error', message: 'API key is invalid' } };
  assert.equal((await mailer.verifyMail()).ok, false);
});
