// Application backups: a full JSON export of the database (see dataset.ts),
// gzip-compressed and stored in the bucket under backups/ (browsable and
// downloadable from the Railway dashboard: bucket → Files → backups).
//
// On Railway's Hobby plan these are the only backups (volume backups are a
// Pro feature). They can be downloaded and restored anywhere with
// `npm run db:restore -- <file>`. The pre-deploy one runs before migrations,
// so it saves only the columns the database already has. See docs/DATABASE.md.
import { config } from '../config';
import { encodeDataset, exportDataset } from './dataset';
import { storage } from './storage';

const PREFIX = 'backups/';

export interface BackupFile {
  name: string;
  bytes: number;
  createdAt: string;
}

export async function listBackups(): Promise<BackupFile[]> {
  const objects = await storage.list(PREFIX);
  return objects
    .filter((item) => /^backups\/gemini-.*\.json\.gz$/.test(item.key))
    .map((item) => ({ name: item.key.slice(PREFIX.length), bytes: item.size, createdAt: item.lastModified.toISOString() }))
    .sort((a, b) => b.name.localeCompare(a.name)); // names start with the timestamp
}

export async function pruneBackups(keep = config.backups.keep): Promise<number> {
  const stale = (await listBackups()).slice(Math.max(keep, 1));
  if (!stale.length) return 0;
  return storage.remove(stale.map((backup) => PREFIX + backup.name));
}

export async function backupDatabase(reason = 'manual'): Promise<BackupFile> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const name = `gemini-${stamp}-${reason.replace(/[^a-z0-9-]/gi, '')}.json.gz`;
  const data = encodeDataset(await exportDataset());
  await storage.put(PREFIX + name, data, 'application/gzip');
  await pruneBackups();
  console.log(`[backup] ${name} (${Math.round(data.length / 1024)} KB, ${storage.kind})`);
  return { name, bytes: data.length, createdAt: new Date().toISOString() };
}

let timer: NodeJS.Timeout | null = null;

/** Backs up now if the newest backup is older than the interval, then on a timer. */
export function startBackupSchedule(): void {
  if (!config.backups.enabled || timer) return;
  const intervalMs = Math.max(config.backups.intervalHours, 1) * 60 * 60 * 1000;
  const run = () => backupDatabase('scheduled').catch((error) => console.error('[backup] Scheduled backup failed:', error));

  listBackups()
    .then((backups) => {
      const newest = backups[0];
      if (!newest || Date.now() - new Date(newest.createdAt).getTime() > intervalMs) {
        setTimeout(run, 30_000).unref(); // let the server finish starting first
      }
    })
    .catch((error) => console.warn('[backup] Could not list backups:', error instanceof Error ? error.message : error));
  timer = setInterval(run, intervalMs);
  timer.unref();
}

export function stopBackupSchedule(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
