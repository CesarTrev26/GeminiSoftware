// System status for the admin panel: database, backups, uploads, email and AI.
import fs from 'fs';
import { Request, Response } from 'express';
import { config } from '../config';
import { pingDatabase, prisma } from '../lib/prisma';
import { aiStatus } from '../services/ai/gemini';
import { backupDatabase, listBackups } from '../services/backup';
import { mailStatus, verifyMail } from '../services/mailer';
import { rebuildStatus } from '../services/siteRebuild';
import { uploadsDir, uploadsSize } from '../services/uploads';

/** Set by server.ts at startup. */
export const startupState = {
  startedAt: new Date().toISOString(),
  journalMode: null as string | null,
};

const fileSize = (file: string | null) => {
  try {
    return file && fs.existsSync(file) ? fs.statSync(file).size : null;
  } catch {
    return null;
  }
};

export const getSystemStatus = async (_req: Request, res: Response) => {
  try {
    const [dbOk, migrations] = await Promise.all([
      pingDatabase(),
      prisma
        .$queryRawUnsafe<Array<{ migration_name: string; finished_at: unknown }>>(
          'SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 1',
        )
        .catch(() => []),
    ]);
    const backups = listBackups();
    let writable = false;
    try {
      fs.accessSync(uploadsDir, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }

    res.json({
      success: true,
      data: {
        version: config.version,
        environment: config.nodeEnv,
        startedAt: startupState.startedAt,
        uptimeSeconds: Math.round(process.uptime()),
        database: {
          ok: dbOk,
          journalMode: startupState.journalMode,
          sizeBytes: fileSize(config.paths.databaseFile),
          lastMigration: migrations[0]?.migration_name ?? null,
        },
        backups: {
          enabled: config.backups.enabled,
          count: backups.length,
          latest: backups[0] ?? null,
          keep: config.backups.keep,
        },
        uploads: { writable, onVolume: uploadsDir.startsWith('/data'), ...uploadsSize() },
        email: { ...mailStatus, host: config.email.host },
        site: { autoRebuild: rebuildStatus.enabled, ...rebuildStatus },
        ai: {
          configured: aiStatus.configured,
          model: aiStatus.model,
          fallbackModels: aiStatus.fallbackModels,
          lastModel: aiStatus.lastModel,
          lastOkAt: aiStatus.lastOkAt,
          lastError: aiStatus.lastError,
          lastErrorAt: aiStatus.lastErrorAt,
        },
      },
    });
  } catch (error) {
    console.error('System status error:', error);
    res.status(500).json({ success: false, message: 'Error al obtener el estado del sistema' });
  }
};

export const runBackup = async (_req: Request, res: Response) => {
  try {
    const backup = await backupDatabase('manual');
    if (!backup) {
      return res.status(400).json({ success: false, message: 'La base de datos no es un archivo SQLite local' });
    }
    return res.json({ success: true, data: backup, message: 'Respaldo creado' });
  } catch (error) {
    console.error('Manual backup error:', error);
    return res.status(500).json({ success: false, message: 'No se pudo crear el respaldo' });
  }
};

export const testEmail = async (_req: Request, res: Response) => {
  const result = await verifyMail();
  res.status(result.ok ? 200 : 502).json({
    success: result.ok,
    message: result.ok ? 'Conexión con el servidor de correo correcta' : `No se pudo conectar: ${result.error}`,
  });
};
