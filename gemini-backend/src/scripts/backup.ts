// `npm run db:backup`: writes a backup now (to the bucket when S3_* variables
// are set, otherwise to the local storage folder).
//
// Also run by `npm run db:release` (Railway's pre-deploy command) before
// migrations, with the reason "pre-migrate".
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { backupDatabase } from '../services/backup';

const reason = process.argv[2] || 'manual';

backupDatabase(reason)
  .then((backup) => console.log(`[backup] Saved backups/${backup.name}`))
  .catch((error) => {
    // P2021: table does not exist. A brand-new database has nothing to save.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2021') {
      console.log('[backup] Skipped: the database has no tables yet (first deploy)');
      return;
    }
    console.error('[backup] Failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
