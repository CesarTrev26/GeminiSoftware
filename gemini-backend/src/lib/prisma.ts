import { PrismaClient } from '@prisma/client';

/**
 * The one Prisma client for the whole API.
 *
 * Every module must import this instead of calling `new PrismaClient()`: each
 * client opens its own connection pool, and several pools writing to the same
 * SQLite file is what produces "database is locked" errors.
 */
export const prisma = new PrismaClient({
  log: process.env.PRISMA_LOG_QUERIES === 'true' ? ['query', 'warn', 'error'] : ['warn', 'error'],
});

export const isSqlite = (process.env.DATABASE_URL ?? '').startsWith('file:');

const JOURNAL_MODES = ['WAL', 'DELETE', 'TRUNCATE', 'PERSIST'];

/**
 * SQLite tuning, applied once at startup:
 * - Journal mode WAL in production: readers no longer wait for a writer (and
 *   the reverse). Development keeps DELETE, because `prisma migrate` needs an
 *   exclusive lock that WAL only grants when no other process (such as the
 *   running dev server) has the file open. In production migrations run in
 *   the container entrypoint before the server starts, so that is not an issue.
 *   Override with SQLITE_JOURNAL_MODE. The mode is stored in the database file.
 * - busy_timeout: a query waits up to 5 s for a lock instead of failing.
 */
export async function configureDatabase(): Promise<{ journalMode: string | null }> {
  if (!isSqlite) return { journalMode: null };
  const wanted = (process.env.SQLITE_JOURNAL_MODE || (process.env.NODE_ENV === 'production' ? 'WAL' : 'DELETE')).toUpperCase();
  const mode = JOURNAL_MODES.includes(wanted) ? wanted : 'WAL';
  // PRAGMAs that return a row must go through $queryRaw on SQLite
  const rows = await prisma.$queryRawUnsafe<Array<{ journal_mode: string }>>(`PRAGMA journal_mode = ${mode};`);
  await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  if (mode === 'WAL') await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
  return { journalMode: rows[0]?.journal_mode ?? null };
}

/** Cheap query used by the health check. */
export async function pingDatabase(): Promise<boolean> {
  try {
    await prisma.$queryRawUnsafe('SELECT 1;');
    return true;
  } catch {
    return false;
  }
}
