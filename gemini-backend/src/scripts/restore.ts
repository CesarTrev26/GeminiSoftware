// `npm run db:restore -- <file>` loads a dataset into the database in
// DATABASE_URL. <file> is a local path (.json or .json.gz) or the name of a
// backup in storage ("gemini-2026-…json.gz" or "backups/gemini-…").
//
// Rows whose id already exists are skipped, so it only adds what is missing.
// To restore over existing data, restore into an empty database instead
// (see docs/DATABASE.md).
import fs from 'fs';
import { Readable } from 'stream';
import { prisma } from '../lib/prisma';
import { decodeDataset, importDataset, tableCounts } from '../services/dataset';
import { storage } from '../services/storage';

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function readSource(source: string): Promise<Buffer> {
  if (fs.existsSync(source)) return fs.promises.readFile(source);
  const key = source.startsWith('backups/') ? source : `backups/${source}`;
  const object = await storage.get(key);
  if (!object) throw new Error(`No local file or ${storage.kind} object named "${source}"`);
  return readAll(object.body);
}

async function main() {
  const source = process.argv[2];
  if (!source) {
    console.error('Usage: npm run db:restore -- <dataset.json[.gz] | backup name>');
    process.exitCode = 1;
    return;
  }
  const dataset = decodeDataset(await readSource(source));
  console.log(`Dataset from "${dataset.source}", exported ${dataset.exportedAt}`);
  const before = await tableCounts();
  const results = await importDataset(dataset);
  const after = await tableCounts();
  console.table(
    results.map((r) => ({ table: r.table, 'in file': r.inFile, before: before[r.table], inserted: r.inserted, after: after[r.table] })),
  );
  const users = results.find((r) => r.table === 'users');
  if (users?.matched) {
    console.log(`[restore] ${users.matched} user(s) already existed with the same email: kept the existing account(s)`);
  }
  for (const r of results.filter((item) => item.ignored)) {
    console.log(`[restore] ${r.table}: left out columns this version no longer has: ${r.ignored?.join(', ')}`);
  }

  // Fewer rows than the file means some were skipped for clashing with
  // existing ones (same slug or email under another id)
  const short = results.filter((r) => after[r.table] < r.inFile);
  if (short.length > 0) {
    console.error(`[restore] Incomplete: ${short.map((r) => r.table).join(', ')} have fewer rows than the file`);
    process.exitCode = 1;
  } else {
    console.log('[restore] Done');
  }
}

main()
  .catch((error) => {
    console.error('[restore] Failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
