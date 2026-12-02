// All configuration comes from environment variables (see .env.example and
// docs/CONFIGURATION.md). Nothing else in the code should read process.env.
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

const env = process.env;

const int = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const list = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
const unique = <T>(items: T[]): T[] => [...new Set(items)];
const placeholder = (value: string | undefined, ...placeholders: string[]) =>
  !value || placeholders.includes(value) ? undefined : value;

const nodeEnv = env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

/** The gemini-backend folder, both when running from src/ (tsx) and dist/ (node). */
const backendRoot = path.resolve(__dirname, '..', '..');
const fromRoot = (target: string) => (path.isAbsolute(target) ? target : path.resolve(backendRoot, target));

/**
 * Persistent storage. On Fly.io the volume is mounted at /data; everything
 * that must survive a deploy (database, uploads, backups) lives there.
 * Locally it is the gemini-backend folder.
 */
const dataDir = fromRoot(env.DATA_DIR || (fs.existsSync('/data') ? '/data' : '.'));

/** SQLite file behind DATABASE_URL ("file:./dev.db" is relative to prisma/). */
const databaseFile = (() => {
  const url = env.DATABASE_URL ?? '';
  if (!url.startsWith('file:')) return null;
  const target = url.slice('file:'.length).split('?')[0];
  return path.isAbsolute(target) ? target : path.resolve(backendRoot, 'prisma', target);
})();

const siteUrl = (env.FRONTEND_URL || env.SITE_URL || (isProduction ? 'https://geminisoftware.mx' : 'http://localhost:4321')).replace(/\/+$/, '');
// EMAIL_USER / EMAIL_PASS are the names CLOUD_DEPLOYMENT.md told to set on
// Fly.io; the code always read SMTP_*. Both are accepted now.
const smtpUser = env.SMTP_USER || env.EMAIL_USER;
const smtpPass = env.SMTP_PASS || env.EMAIL_PASS;
const adminEmail = env.ADMIN_EMAIL || 'admin@geminisoftware.mx';
const jwtSecret = placeholder(env.JWT_SECRET, 'your-secret-key', 'your-super-secret-jwt-key-change-in-production');

export const config = {
  env: nodeEnv,
  nodeEnv,
  isProduction,
  port: int(env.PORT, 3001),
  /** Shown by /api/health. CI passes the git commit at build time. */
  version: env.APP_VERSION || env.FLY_IMAGE_REF || 'dev',
  /** Set by docker-entrypoint.sh: ok | baselined | failed | skipped */
  migrationsStatus: env.MIGRATIONS_STATUS || 'not-run',
  siteUrl,
  adminUrl: `${siteUrl}/admin`,

  paths: {
    backendRoot,
    dataDir,
    databaseFile,
    uploadsDir: fromRoot(env.UPLOAD_DIR || path.join(dataDir, 'uploads')),
    backupsDir: fromRoot(env.BACKUP_DIR || path.join(dataDir, 'backups')),
  },

  cors: {
    // CORS_ORIGINS (plural) is accepted too: both names were used in the past
    origin: unique([
      ...(list(env.CORS_ORIGIN || env.CORS_ORIGINS).length
        ? list(env.CORS_ORIGIN || env.CORS_ORIGINS)
        : ['http://localhost:4321', 'http://localhost:4322', 'http://localhost:4323', 'http://localhost:3000']),
      siteUrl,
    ]),
    credentials: true,
  },

  jwt: {
    secret: jwtSecret || 'your-secret-key',
    expiresIn: env.JWT_EXPIRES_IN || '7d',
    isDefault: !jwtSecret,
  },

  email: {
    host: env.SMTP_HOST || 'smtp.hostinger.com',
    port: int(env.SMTP_PORT, 465),
    // Port 465 is implicit TLS whatever SMTP_SECURE says (same rule as before)
    secure: env.SMTP_SECURE === 'true' || int(env.SMTP_PORT, 465) === 465,
    user: smtpUser,
    pass: smtpPass,
    /** May include a display name: "Gemini Software <contact@…>" */
    from: env.EMAIL_FROM || (smtpUser ? `Gemini Software <${smtpUser}>` : 'Gemini Software <contact@geminisoftware.mx>'),
    /** Set to "false" only for a mail server with a broken certificate */
    tlsRejectUnauthorized: env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false',
    recipients: {
      /** Contact form and quote requests */
      forms: list(env.NOTIFY_EMAILS).length ? list(env.NOTIFY_EMAILS) : unique([smtpUser, adminEmail].filter(Boolean) as string[]),
      /** AI chat lead alerts */
      leads: list(env.LEAD_NOTIFY_EMAILS).length ? list(env.LEAD_NOTIFY_EMAILS) : [adminEmail],
    },
  },

  upload: {
    dir: fromRoot(env.UPLOAD_DIR || path.join(dataDir, 'uploads')),
    maxFileSize: int(env.MAX_FILE_SIZE, 5 * 1024 * 1024),
    allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  },

  admin: {
    email: adminEmail,
    password: env.ADMIN_PASSWORD || 'admin123456',
    isDefaultPassword: !env.ADMIN_PASSWORD,
  },

  /** Optional: rebuild the website on Vercel after content changes */
  siteRebuild: {
    hookUrl: env.VERCEL_DEPLOY_HOOK_URL || undefined,
    delayMs: int(env.SITE_REBUILD_DELAY_SECONDS, 120) * 1000,
  },

  backups: {
    enabled: env.BACKUPS !== 'false',
    keep: int(env.BACKUP_KEEP, 14),
    intervalHours: int(env.BACKUP_INTERVAL_HOURS, 24),
  },

  /** Public facts the AI assistant may share. Keep them in sync with the site. */
  company: {
    name: 'Gemini Software',
    email: env.COMPANY_EMAIL || env.CONTACT_EMAIL || 'contact@geminisoftware.mx',
    whatsapp: env.COMPANY_WHATSAPP || '+52 81 3660 0062',
    hours: env.COMPANY_HOURS || 'Lunes a viernes de 9:00 a 18:00 (hora del centro de México)',
    city: 'Monterrey, Nuevo León, México',
    website: siteUrl,
  },

  ai: {
    apiKey: placeholder(env.GEMINI_API_KEY, 'your-gemini-api-key-here'),
    /** Chat replies. Checked against the Gemini API on 2026-12-01. */
    model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    /** Tried in order when the main model fails (retired, overloaded, timeout) */
    fallbackModels: list(env.GEMINI_FALLBACK_MODELS ?? 'gemini-3.1-flash-lite'),
    /** Lead scoring (structured JSON). Defaults to the chat model. */
    analysisModel: env.GEMINI_ANALYSIS_MODEL || env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    /** MINIMAL keeps replies fast. Empty or NONE sends no thinking setting. */
    thinkingLevel: (env.GEMINI_THINKING_LEVEL ?? 'MINIMAL').toUpperCase(),
    /** v1 by default; "v1beta" is needed for the -latest model aliases */
    apiVersion: env.GEMINI_API_VERSION || undefined,
    timeoutMs: int(env.GEMINI_TIMEOUT_MS, 25000),
    maxOutputTokens: int(env.GEMINI_MAX_OUTPUT_TOKENS, 700),
    leadAnalysis: env.AI_LEAD_ANALYSIS !== 'false',
    /** Lowest lead level that emails the team: POTENTIAL_LEAD (default) or HOT_LEAD */
    alertFrom: env.LEAD_ALERT_LEVEL === 'HOT_LEAD' ? 'HOT_LEAD' : 'POTENTIAL_LEAD',
    /** Earlier messages sent to the model as context */
    historyMessages: int(env.AI_HISTORY_MESSAGES, 16),
    /** Visitor messages allowed per conversation (abuse protection) */
    maxUserMessages: int(env.AI_MAX_MESSAGES_PER_CONVERSATION, 60),
  },

  // Kept for code that still reads config.gemini
  gemini: {
    apiKey: placeholder(env.GEMINI_API_KEY, 'your-gemini-api-key-here'),
  },
};

/** Configuration problems worth a loud log line at startup. */
export function configWarnings(): string[] {
  const warnings: string[] = [];
  if (config.jwt.isDefault) {
    warnings.push('JWT_SECRET is not set: admin sessions are signed with a public default key. Set a long random secret.');
  } else if ((env.JWT_SECRET ?? '').length < 32) {
    warnings.push('JWT_SECRET is shorter than 32 characters. Use a long random value.');
  }
  if (config.admin.isDefaultPassword) {
    warnings.push('ADMIN_PASSWORD is not set: a first admin account would be created with the default password.');
  }
  if (!config.email.user || !config.email.pass) {
    warnings.push('SMTP_USER / SMTP_PASS (or EMAIL_USER / EMAIL_PASS) are not set: notification emails are disabled.');
  }
  if (!config.ai.apiKey) {
    warnings.push('GEMINI_API_KEY is not set: the chat answers with canned replies only.');
  }
  if (!config.email.tlsRejectUnauthorized) {
    warnings.push('SMTP_TLS_REJECT_UNAUTHORIZED=false: the mail server certificate is not verified.');
  }
  return warnings;
}

export default config;
