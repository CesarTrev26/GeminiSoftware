// Portable copy of the whole database ("dataset"): every table as JSON.
//
// Used for the app's own backups (stored in the bucket next to the images),
// restores, and the one-time move of the old Fly.io SQLite data
// (scripts/sqlite-to-dataset.mjs writes the same format).
import { gunzipSync, gzipSync } from 'zlib';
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

export async function exportDataset(source = 'postgres'): Promise<Dataset> {
  const tables: Dataset['tables'] = {};
  for (const { model, table } of DATASET_MODELS) {
    // Dates become ISO strings and Decimals strings in JSON.stringify
    tables[table] = JSON.parse(JSON.stringify(await delegate(model).findMany()));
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
}

/**
 * Inserts the rows of a dataset. Rows whose id already exists are skipped, so
 * running it twice (or after new data arrived) only adds what is missing.
 */
export async function importDataset(dataset: Dataset): Promise<ImportResult[]> {
  const results: ImportResult[] = [];
  for (const { model, table } of DATASET_MODELS) {
    const rows = dataset.tables[table] ?? [];
    let inserted = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const { count } = await delegate(model).createMany({ data: rows.slice(i, i + 500), skipDuplicates: true });
      inserted += count;
    }
    results.push({ table, inFile: rows.length, inserted });
  }
  return results;
}

export async function tableCounts(): Promise<Record<TableName, number>> {
  const counts = {} as Record<TableName, number>;
  for (const { model, table } of DATASET_MODELS) counts[table] = await delegate(model).count();
  return counts;
}
