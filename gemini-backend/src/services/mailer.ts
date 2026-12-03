// Sends every email the API sends (contact form, quote requests, AI lead
// alerts, chat form, the visitor confirmation).
//
// Two ways out:
// - Resend's HTTPS API when RESEND_API_KEY is set. Production uses it:
//   Railway's Hobby plan blocks outgoing SMTP ports (25, 465, 587, 2525).
// - SMTP (SMTP_HOST, SMTP_USER, SMTP_PASS) otherwise: local development or a
//   host that allows it.
import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import { config } from '../config';

const provider: 'resend' | 'smtp' = config.email.resendApiKey ? 'resend' : 'smtp';
const configured = provider === 'resend' || Boolean(config.email.user && config.email.pass);

const transporter =
  provider === 'smtp'
    ? nodemailer.createTransport({
        host: config.email.host,
        port: config.email.port,
        secure: config.email.secure,
        auth: configured ? { user: config.email.user, pass: config.email.pass } : undefined,
        tls: { rejectUnauthorized: config.email.tlsRejectUnauthorized },
        // Never let a slow mail server hold a request for long
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      })
    : null;

/** Last results, shown on the admin "Estado del sistema" card. */
export const mailStatus = {
  configured,
  provider,
  /** What the admin card shows as the mail server */
  server: provider === 'resend' ? 'Resend (API)' : config.email.host,
  lastSentAt: null as string | null,
  lastError: null as string | null,
  lastErrorAt: null as string | null,
};

export interface Mail {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}

function recordError(message: string): void {
  mailStatus.lastError = message;
  mailStatus.lastErrorAt = new Date().toISOString();
}

/** Resend's error body is {statusCode, name, message}; anything else is shown as is. */
async function resendError(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  try {
    const body = JSON.parse(text) as { name?: string; message?: string };
    if (body.message) return `${body.name ? `${body.name}: ` : ''}${body.message} (HTTP ${response.status})`;
  } catch {
    // not JSON
  }
  return `HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`;
}

async function sendWithResend(mail: Mail, to: string[]): Promise<string> {
  const response = await fetch(`${config.email.resendApiUrl}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.email.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: config.email.from,
      to,
      subject: mail.subject,
      html: mail.html,
      ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(await resendError(response));
  const data = (await response.json().catch(() => ({}))) as { id?: string };
  return data.id ?? 'sin id';
}

async function sendWithSmtp(mail: Mail, to: string[]): Promise<string> {
  const options: SendMailOptions = {
    from: config.email.from,
    to: to.join(', '),
    subject: mail.subject,
    html: mail.html,
    replyTo: mail.replyTo,
  };
  const info = await transporter!.sendMail(options);
  return info.messageId;
}

/**
 * Sends an email and reports whether it went out. Never throws: a broken mail
 * service must not turn a saved form into an error for the visitor.
 */
export async function sendMail(mail: Mail): Promise<boolean> {
  const to = (Array.isArray(mail.to) ? mail.to : [mail.to]).filter(Boolean);
  if (!configured || to.length === 0) {
    console.warn(`[mail] Not sent (${configured ? 'no recipients' : 'email not configured'}): ${mail.subject}`);
    return false;
  }
  try {
    const id = provider === 'resend' ? await sendWithResend(mail, to) : await sendWithSmtp(mail, to);
    mailStatus.lastSentAt = new Date().toISOString();
    console.log(`[mail] Sent "${mail.subject}" via ${provider} (${id})`);
    return true;
  } catch (error) {
    recordError(error instanceof Error ? error.message : String(error));
    console.error(`[mail] Failed "${mail.subject}" via ${provider}: ${mailStatus.lastError}`);
    return false;
  }
}

/** The domain of the From address ("Gemini Software <contact@geminisoftware.mx>" → geminisoftware.mx). */
const fromDomain = () => (config.email.from.match(/@([^>\s]+)/)?.[1] ?? '').toLowerCase();

/**
 * Checks without sending anything. Resend: the key works and the From
 * domain is verified (a sending-only key cannot list domains, so only the key
 * is checked). SMTP: opens a session to check host, port and credentials.
 */
export async function verifyMail(): Promise<{ ok: boolean; error?: string }> {
  if (!configured) return { ok: false, error: 'Falta RESEND_API_KEY (o SMTP_USER / SMTP_PASS)' };
  try {
    if (provider === 'smtp') {
      await transporter!.verify();
      return { ok: true };
    }
    const response = await fetch(`${config.email.resendApiUrl}/domains`, {
      headers: { Authorization: `Bearer ${config.email.resendApiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401) {
      const message = await resendError(response);
      // The key is valid but may only send: that is the recommended kind
      if (/restricted_api_key/.test(message)) return { ok: true };
      throw new Error(message);
    }
    if (!response.ok) throw new Error(await resendError(response));
    const { data = [] } = (await response.json()) as { data?: Array<{ name: string; status: string }> };
    const domain = fromDomain();
    const match = data.find((item) => item.name.toLowerCase() === domain);
    if (!match) throw new Error(`El dominio ${domain} no está agregado en Resend`);
    if (match.status !== 'verified') throw new Error(`El dominio ${domain} aún no está verificado en Resend (estado: ${match.status})`);
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recordError(message);
    return { ok: false, error: message };
  }
}
