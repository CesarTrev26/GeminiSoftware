// Command-line backup: `npm run db:backup` locally, or
// `node dist/scripts/backup.js pre-migrate` from the container entrypoint.
// Exits 0 when there is no database yet (first deploy).
import { prisma } from '../lib/prisma';
import { backupDatabase } from '../services/backup';

const reason = process.argv[2] || 'manual';

backupDatabase(reason)
  .then((backup) => {
    console.log(backup ? `[backup] Saved ${backup.name}` : '[backup] No SQLite database file yet, nothing to back up');
  })
  .catch((error) => {
    console.error('[backup] Failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
