import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { config, configWarnings } from './config';
import routes, { health } from './routes';
import { seedAdminUser } from './controllers/authController';
import { startupState } from './controllers/systemController';
import { configureDatabase, prisma } from './lib/prisma';
import { loginLimiter } from './middleware/rateLimits';
import { getKnowledge } from './services/ai/knowledge';
import { flushLeadAnalyses } from './services/ai/leads';
import { startBackupSchedule, stopBackupSchedule } from './services/backup';
import { flushSiteRebuild } from './services/siteRebuild';
import { ensureUploadDirs, uploadsDir } from './services/uploads';

const app = express();

// Fly.io terminates TLS in front of the app; trust its X-Forwarded-For so
// rate limits and logs see the visitor's IP
app.set('trust proxy', 1);
app.disable('x-powered-by');

// CORS - must be before other middleware
app.use(
  cors({
    origin: (origin, callback) => {
      // No Origin header: server-side rendering, curl, health checks
      if (!origin) return callback(null, true);
      if (config.cors.origin.includes(origin)) return callback(null, true);

      let hostname = '';
      try {
        hostname = new URL(origin).hostname;
      } catch {
        hostname = '';
      }
      // In development, accept the site on any local port: Astro moves to
      // 4322, 4323… when 4321 is already taken
      const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1';
      if (isLoopback && !config.isProduction) return callback(null, true);
      // Vercel preview deployments (*.vercel.app)
      if (hostname.endsWith('.vercel.app')) return callback(null, true);

      console.warn(`[CORS] Blocked origin: ${origin}`);
      callback(Object.assign(new Error('Not allowed by CORS'), { status: 403 }));
    },
    credentials: true,
  }),
);

// Uploaded images. Before helmet so the cross-origin headers below win.
// File names are unique per upload, so browsers may cache them for a year.
app.use(
  '/uploads',
  express.static(uploadsDir, {
    maxAge: '365d',
    immutable: true,
    setHeaders: (res) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Access-Control-Allow-Origin', '*');
    },
  }),
);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);

// Compress JSON, but never the chat stream: compression buffers it
app.use(
  compression({
    filter: (req, res) => {
      const type = String(res.getHeader('Content-Type') ?? '');
      if (type.includes('text/event-stream')) return false;
      return compression.filter(req, res);
    },
  }),
);

// Health checks are not rate limited (Fly.io polls them)
app.get('/health', health);

// General limit; stricter ones are applied per route (src/middleware/rateLimits.ts)
app.use(
  '/api/',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 500,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
    message: {
      success: false,
      message: 'Demasiadas solicitudes, por favor intenta de nuevo más tarde.',
    },
  }),
);
app.use('/api/auth/login', loginLimiter);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.use('/api', routes);

app.get('/', (_req, res) => {
  res.json({
    name: 'Gemini Software API',
    version: config.version,
    health: '/api/health',
    docs: 'https://github.com/CesarTrev26/GeminiSoftware/blob/main/docs/API.md',
  });
});

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Ruta no encontrada',
  });
});

// Errors thrown by middleware (bad JSON, body too large, CORS…)
app.use((err: Error & { status?: number; statusCode?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status ?? err.statusCode ?? 500;
  if (status >= 500) console.error('Error:', err);
  const messages: Record<string, string> = {
    'entity.parse.failed': 'El cuerpo de la solicitud no es JSON válido',
    'entity.too.large': 'La solicitud es demasiado grande',
  };
  res.status(status).json({
    success: false,
    message: (err.type && messages[err.type]) || (status >= 500 ? 'Error interno del servidor' : err.message),
    ...(config.nodeEnv === 'development' && status >= 500 && { stack: err.stack }),
  });
});

async function start() {
  for (const warning of configWarnings()) {
    console.warn(`⚠️  ${warning}`);
  }

  const { journalMode } = await configureDatabase();
  startupState.journalMode = journalMode;
  await seedAdminUser();
  ensureUploadDirs();
  startBackupSchedule();
  // Warm the assistant's catalog so the first chat message is not slower
  getKnowledge().catch((error) => console.warn('[ai] Could not load the catalog yet:', error));

  const server = app.listen(config.port, () => {
    console.log(
      [
        `Gemini Software API ${config.version} (${config.nodeEnv}) listening on port ${config.port}`,
        `  database: ${config.paths.databaseFile ?? 'not SQLite'} (journal: ${journalMode ?? 'n/a'})`,
        `  uploads:  ${uploadsDir}`,
        `  backups:  ${config.paths.backupsDir}`,
      ].join('\n'),
    );
  });

  // Fly.io sends SIGINT/SIGTERM before replacing the machine: finish the
  // requests in flight, let lead alerts go out, then close the database
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal} received, shutting down…`);
    stopBackupSchedule();
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    server.close(async () => {
      await flushLeadAnalyses().catch(() => undefined);
      await flushSiteRebuild().catch(() => undefined);
      await prisma.$disconnect().catch(() => undefined);
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch(async (error) => {
  console.error('Failed to start server:', error);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
