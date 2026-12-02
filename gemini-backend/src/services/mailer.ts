// The one SMTP connection for every email the API sends (contact form, quote
// requests, AI lead alerts, the visitor confirmation).
import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import { config } from '../config';

const configured = Boolean(config.email.user && config.email.pass);

const transporter = nodemailer.createTransport({
  host: config.email.host,
  port: config.email.port,
  secure: config.email.secure,
  auth: configured ? { user: config.email.user, pass: config.email.pass } : undefined,
  tls: { rejectUnauthorized: config.email.tlsRejectUnauthorized },
  // Never let a slow mail server hold a request for long
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
});

/** Last results, shown on the admin "Estado del sistema" card. */
export const mailStatus = {
  configured,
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

/**
 * Sends an email and reports whether it went out. Never throws: a broken mail
 * server must not turn a saved form into an error for the visitor.
 */
export async function sendMail(mail: Mail): Promise<boolean> {
  const to = (Array.isArray(mail.to) ? mail.to : [mail.to]).filter(Boolean);
  if (!configured || to.length === 0) {
    console.warn(`[mail] Not sent (${configured ? 'no recipients' : 'SMTP not configured'}): ${mail.subject}`);
    return false;
  }
  const options: SendMailOptions = {
    from: config.email.from,
    to: to.join(', '),
    subject: mail.subject,
    html: mail.html,
    replyTo: mail.replyTo,
  };
  try {
    const info = await transporter.sendMail(options);
    mailStatus.lastSentAt = new Date().toISOString();
    console.log(`[mail] Sent "${mail.subject}" (${info.messageId})`);
    return true;
  } catch (error) {
    mailStatus.lastError = error instanceof Error ? error.message : String(error);
    mailStatus.lastErrorAt = new Date().toISOString();
    console.error(`[mail] Failed "${mail.subject}": ${mailStatus.lastError}`);
    return false;
  }
}

/** Opens an SMTP session to check host, port and credentials. */
export async function verifyMail(): Promise<{ ok: boolean; error?: string }> {
  if (!configured) return { ok: false, error: 'SMTP_USER / SMTP_PASS no están configurados' };
  try {
    await transporter.verify();
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    mailStatus.lastError = message;
    mailStatus.lastErrorAt = new Date().toISOString();
    return { ok: false, error: message };
  }
}
