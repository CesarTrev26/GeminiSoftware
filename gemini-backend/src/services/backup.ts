// SQLite backups on the data volume.
//
// `VACUUM INTO` writes a consistent, compacted copy of the live database even
// while the API is serving requests (copying the .db file is not safe in WAL
// mode: recent writes live in the -wal file). Backups are taken:
// - before migrations, by the container entrypoint (scripts/backup.ts)
// - every BACKUP_INTERVAL_HOURS while the API runs
// - on demand from the admin panel
// Only the newest BACKUP_KEEP files are kept. They protect against a bad
// migration or an accidental delete; the Fly volume snapshots (daily, 5 days)
// protect against losing the volume itself. See docs/DATABASE.md.
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { isSqlite, prisma } from '../lib/prisma';

const PREFIX = 'gemini-';

export interface BackupFile {
  name: string;
  bytes: number;
  createdAt: string;
}

export function listBackups(): BackupFile[] {
  const dir = config.paths.backupsDir;
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(PREFIX) && name.endsWith('.db'))
    .map((name) => {
      const stat = fs.statSync(path.join(dir, name));
      return { name, bytes: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function pruneBackups(keep = config.backups.keep): number {
  const stale = listBackups().slice(Math.max(keep, 1));
  for (const backup of stale) {
    fs.unlinkSync(path.join(config.paths.backupsDir, backup.name));
  }
  return stale.length;
}

/** Writes a backup and returns it, or null when there is nothing to back up. */
export async function backupDatabase(reason = 'manual'): Promise<BackupFile | null> {
  const source = config.paths.databaseFile;
  if (!isSqlite || !source || !fs.existsSync(source)) return null;

  fs.mkdirSync(config.paths.backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const name = `${PREFIX}${stamp}-${reason.replace(/[^a-z0-9-]/gi, '')}.db`;
  const target = path.join(config.paths.backupsDir, name);

  // The path is built by us (no user input); quotes are doubled for SQL anyway
  await prisma.$executeRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  pruneBackups();
  const stat = fs.statSync(target);
  console.log(`[backup] ${name} (${Math.round(stat.size / 1024)} KB)`);
  return { name, bytes: stat.size, createdAt: stat.mtime.toISOString() };
}

let timer: NodeJS.Timeout | null = null;

/** Takes a backup now if the newest one is older than the interval, then on a timer. */
export function startBackupSchedule(): void {
  if (!config.backups.enabled || !isSqlite || timer) return;
  const intervalMs = Math.max(config.backups.intervalHours, 1) * 60 * 60 * 1000;
  const run = () => backupDatabase('scheduled').catch((error) => console.error('[backup] Scheduled backup failed:', error));

  const newest = listBackups()[0];
  if (!newest || Date.now() - new Date(newest.createdAt).getTime() > intervalMs) {
    // Let the server finish starting first
    setTimeout(run, 30_000).unref();
  }
  timer = setInterval(run, intervalMs);
  timer.unref();
}

export function stopBackupSchedule(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
