// Portable copy of the whole database ("dataset"): every table as JSON.
//
// Used for the app's own backups (stored in the bucket next to the images),
// restores, and the one-time move of the old Fly.io SQLite data
// (scripts/sqlite-to-dataset.mjs writes the same format).
import { gunzipSync, gzipSync } from 'zlib';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';

/** Models in foreign-key order: parents before children. */
export const DATASET_MODELS = [
  { model: 'user', table: 'users' },
  { model: 'project', table: 'projects' },
  { model: 'projectImage', table: 'project_images' },
  { model: 'service', table: 'services' },
  { model: 'contact', table: 'contacts' },
  { model: 'quoteRequest', table: 'quote_requests' },
  { model: 'chatConversation', table: 'chat_conversations' },
  { model: 'chatMessage', table: 'chat_messages' },
  { model: 'testimonial', table: 'testimonials' },
  { model: 'setting', table: 'settings' },
] as const;

export type TableName = (typeof DATASET_MODELS)[number]['table'];

export interface Dataset {
  format: 'gemini-dataset';
  version: 1;
  exportedAt: string;
  source: string;
  tables: Partial<Record<TableName, Array<Record<string, unknown>>>>;
}

interface Delegate {
  findMany(args?: unknown): Promise<Array<Record<string, unknown>>>;
  createMany(args: { data: Array<Record<string, unknown>>; skipDuplicates?: boolean }): Promise<{ count: number }>;
  count(): Promise<number>;
}
const delegate = (model: string) => (prisma as unknown as Record<string, Delegate>)[model];

/** The database has none of the tables yet (first deploy): nothing to back up. */
export class EmptyDatabaseError extends Error {
  constructor() {
    super('The database has no tables yet');
    this.name = 'EmptyDatabaseError';
  }
}

/** A model's stored fields (not relations), with their column names. */
function storedFields(model: string): Array<{ field: string; column: string }> {
  const name = model[0].toUpperCase() + model.slice(1);
  const found = Prisma.dmmf.datamodel.models.find((item) => item.name === name);
  if (!found) throw new Error(`Unknown model: ${model}`);
  return found.fields
    .filter((field) => field.kind === 'scalar' || field.kind === 'enum')
    .map((field) => ({ field: field.name, column: field.dbName ?? field.name }));
}

/** Column names of each table in the database as it is right now. */
async function databaseColumns(): Promise<Map<string, Set<string>>> {
  const rows = await prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
    SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`;
  const columns = new Map<string, Set<string>>();
  for (const row of rows) {
    const table = columns.get(row.table_name) ?? new Set<string>();
    table.add(row.column_name);
    columns.set(row.table_name, table);
  }
  return columns;
}

export async function exportDataset(source = 'postgres'): Promise<Dataset> {
  // Only what the database has now: the pre-deploy backup runs the new code
  // before the migrations, so the code may know columns (or tables) that the
  // pending migrations have yet to add.
  const columns = await databaseColumns();
  if (!DATASET_MODELS.some(({ table }) => columns.has(table))) throw new EmptyDatabaseError();
  const tables: Dataset['tables'] = {};
  for (const { model, table } of DATASET_MODELS) {
    const present = columns.get(table);
    if (!present) continue;
    const select = Object.fromEntries(
      storedFields(model)
        .filter(({ column }) => present.has(column))
        .map(({ field }) => [field, true]),
    );
    // Dates become ISO strings and Decimals strings in JSON.stringify
    tables[table] = JSON.parse(JSON.stringify(await delegate(model).findMany({ select })));
  }
  return { format: 'gemini-dataset', version: 1, exportedAt: new Date().toISOString(), source, tables };
}

export const encodeDataset = (dataset: Dataset): Buffer => gzipSync(Buffer.from(JSON.stringify(dataset)));

export function decodeDataset(data: Buffer): Dataset {
  const text = (data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data).toString('utf8');
  const parsed = JSON.parse(text) as Dataset;
  if (parsed.format !== 'gemini-dataset' || parsed.version !== 1 || typeof parsed.tables !== 'object') {
    throw new Error('Not a Gemini dataset file');
  }
  return parsed;
}

export interface ImportResult {
  table: TableName;
  inFile: number;
  inserted: number;
  /** users only: file rows matched to an existing account with the same email */
  matched?: number;
  /** Columns in the file that this version no longer has (left out) */
  ignored?: string[];
}

/** Columns that point at users.id */
const USER_REFERENCES: Partial<Record<TableName, string>> = {
  projects: 'authorId',
  contacts: 'assignedToId',
  quote_requests: 'assignedToId',
};

/**
 * File user id → id of an existing account with the same email (ignoring
 * capitals) but another id, e.g. the admin the API created on its first start.
 */
async function matchExistingUsers(rows: Array<Record<string, unknown>>): Promise<Map<string, string>> {
  const matches = new Map<string, string>();
  if (rows.length === 0) return matches;
  const existing = await prisma.user.findMany({ select: { id: true, email: true } });
  const byEmail = new Map(existing.map((user) => [user.email.toLowerCase(), user.id]));
  for (const row of rows) {
    const id = byEmail.get(String(row.email ?? '').toLowerCase());
    if (id && id !== row.id) matches.set(String(row.id), id);
  }
  return matches;
}

/**
 * Inserts the rows of a dataset. Rows whose id already exists are skipped, so
 * running it twice (or after new data arrived) only adds what is missing.
 * A user whose email already exists keeps the existing account; the file's
 * projects, contacts and quotes are pointed at it.
 */
export async function importDataset(dataset: Dataset): Promise<ImportResult[]> {
  const userMatches = await matchExistingUsers(dataset.tables.users ?? []);
  const results: ImportResult[] = [];
  for (const { model, table } of DATASET_MODELS) {
    let rows = dataset.tables[table] ?? [];
    const inFile = rows.length;
    // A backup from before a migration that removed a column still restores
    const known = new Set(storedFields(model).map(({ field }) => field));
    const ignored = [...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => !known.has(key))))];
    if (ignored.length) {
      rows = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => known.has(key))));
    }
    if (table === 'users') rows = rows.filter((row) => !userMatches.has(String(row.id)));
    const reference = USER_REFERENCES[table];
    if (reference && userMatches.size > 0) {
      rows = rows.map((row) => {
        const target = userMatches.get(String(row[reference]));
        return target ? { ...row, [reference]: target } : row;
      });
    }
    let inserted = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const { count } = await delegate(model).createMany({ data: rows.slice(i, i + 500), skipDuplicates: true });
      inserted += count;
    }
    results.push({
      table,
      inFile,
      inserted,
      ...(table === 'users' && userMatches.size > 0 && { matched: userMatches.size }),
      ...(ignored.length > 0 && { ignored }),
    });
  }
  return results;
}

export async function tableCounts(): Promise<Record<TableName, number>> {
  const counts = {} as Record<TableName, number>;
  for (const { model, table } of DATASET_MODELS) counts[table] = await delegate(model).count();
  return counts;
}
