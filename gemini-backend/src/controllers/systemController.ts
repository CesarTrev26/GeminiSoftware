// System status for the admin panel: database, backups, file storage, email,
// site republishing and AI.
import { Request, Response } from 'express';
import { config } from '../config';
import { databaseSize, pingDatabase, prisma } from '../lib/prisma';
import { aiStatus } from '../services/ai/gemini';
import { backupDatabase, listBackups } from '../services/backup';
import { mailStatus, verifyMail } from '../services/mailer';
import { rebuildStatus } from '../services/siteRebuild';
import { storage } from '../services/storage';
import { uploadsSize } from '../services/uploads';

/** When this process started (module load). */
export const startupState = {
  startedAt: new Date().toISOString(),
};

export const getSystemStatus = async (_req: Request, res: Response) => {
  try {
    const [dbOk, sizeBytes, migrations, storageOk, backups, uploads] = await Promise.all([
      pingDatabase(),
      databaseSize(),
      prisma
        .$queryRawUnsafe<Array<{ migration_name: string }>>(
          'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 1',
        )
        .catch(() => []),
      storage.check(),
      listBackups().catch(() => []),
      uploadsSize().catch(() => ({ files: 0, bytes: 0 })),
    ]);

    res.json({
      success: true,
      data: {
        version: config.version,
        environment: config.nodeEnv,
        startedAt: startupState.startedAt,
        uptimeSeconds: Math.round(process.uptime()),
        database: {
          ok: dbOk,
          engine: 'postgresql',
          sizeBytes,
          lastMigration: migrations[0]?.migration_name ?? null,
        },
        backups: {
          enabled: config.backups.enabled,
          count: backups.length,
          latest: backups[0] ?? null,
          keep: config.backups.keep,
        },
        uploads: { storage: storage.kind, writable: storageOk, ...uploads },
        email: { ...mailStatus, host: mailStatus.server },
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
    message: result.ok ? 'El servicio de correo responde correctamente' : `El correo no funciona: ${result.error}`,
  });
};
