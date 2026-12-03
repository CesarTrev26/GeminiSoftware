// Converts the old SQLite database (Fly.io's /data/database.db or prisma/dev.db)
// into a dataset file that `npm run db:restore` loads into PostgreSQL.
//
//   node --experimental-sqlite scripts/sqlite-to-dataset.mjs <database.db> <out.json.gz>
//
// Reads the file read-only. Handles both schema versions (before and after
// the December 2026 migration): missing columns are left out, old status
// spellings are normalised, SQLite integers become dates and booleans.
import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Usage: node --experimental-sqlite scripts/sqlite-to-dataset.mjs <database.db> <out.json.gz>');
  process.exit(1);
}

const db = new DatabaseSync(input, { readOnly: true });

const BOOLEANS = new Set(['inProgress', 'featured', 'published', 'hasStore', 'needsTraining']);
const DATES = new Set(['createdAt', 'updatedAt', 'publishedAt', 'analyzedAt', 'lastMessageAt']);

const CONTACT = { PENDING: 'NEW', RESOLVED: 'CONVERTED' };
const CONTACT_OK = ['NEW', 'IN_PROGRESS', 'CONTACTED', 'CONVERTED', 'ARCHIVED'];
const QUOTE = { PENDING: 'NEW', ACCEPTED: 'WON', REJECTED: 'LOST' };
const QUOTE_OK = ['NEW', 'REVIEWING', 'QUOTED', 'WON', 'LOST'];
const normalise = (value, legacy, allowed) => {
  const upper = String(value ?? '').toUpperCase();
  const mapped = legacy[upper] ?? upper;
  return allowed.includes(mapped) ? mapped : 'NEW';
};

function convert(table, row) {
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) continue;
    if (DATES.has(key)) out[key] = new Date(typeof value === 'number' ? value : Number(value) || value).toISOString();
    else if (BOOLEANS.has(key)) out[key] = Boolean(value);
    else if (key === 'quotedAmount') out[key] = String(value);
    else if (typeof value === 'bigint') out[key] = Number(value);
    else out[key] = value;
  }
  if (table === 'contacts') out.status = normalise(out.status, CONTACT, CONTACT_OK);
  if (table === 'quote_requests') out.status = normalise(out.status, QUOTE, QUOTE_OK);
  if (table === 'chat_conversations') {
    if (!out.notifiedStatus && ['POTENTIAL_LEAD', 'HOT_LEAD'].includes(out.status)) out.notifiedStatus = out.status;
    if (!out.lastMessageAt && out.updatedAt) out.lastMessageAt = out.updatedAt;
  }
  return out;
}

const TABLES = [
  'users',
  'projects',
  'project_images',
  'services',
  'contacts',
  'quote_requests',
  'chat_conversations',
  'chat_messages',
  'testimonials',
  'settings',
];
const existing = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));

const tables = {};
for (const table of TABLES) {
  tables[table] = existing.has(table) ? db.prepare(`SELECT * FROM "${table}"`).all().map((row) => convert(table, row)) : [];
}

const dataset = { format: 'gemini-dataset', version: 1, exportedAt: new Date().toISOString(), source: `sqlite:${input}`, tables };
fs.writeFileSync(output, gzipSync(Buffer.from(JSON.stringify(dataset))));
console.table(Object.fromEntries(TABLES.map((t) => [t, tables[t].length])));
console.log(`Wrote ${output}`);
