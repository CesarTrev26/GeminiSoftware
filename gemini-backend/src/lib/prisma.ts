import { PrismaClient } from '@prisma/client';

/**
 * The one Prisma client for the whole API (PostgreSQL).
 *
 * Every module must import this instead of calling `new PrismaClient()`:
 * each client opens its own connection pool.
 */
export const prisma = new PrismaClient({
  log: process.env.PRISMA_LOG_QUERIES === 'true' ? ['query', 'warn', 'error'] : ['warn', 'error'],
});

/** Cheap query used by the health check. */
export async function pingDatabase(): Promise<boolean> {
  try {
    await prisma.$queryRawUnsafe('SELECT 1;');
    return true;
  } catch {
    return false;
  }
}

/** Size of the current database in bytes (system status card). */
export async function databaseSize(): Promise<number | null> {
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ size: bigint | number }>>('SELECT pg_database_size(current_database()) AS size;');
    return rows[0] ? Number(rows[0].size) : null;
  } catch {
    return null;
  }
}
