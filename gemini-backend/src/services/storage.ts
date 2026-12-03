// File storage for uploaded images and database backups.
//
// Production: a Railway Storage Bucket (S3-compatible, private). Files are
// browsable in the Railway dashboard (bucket → Files). Images are served to
// visitors by the API at /uploads/<key> (buckets cannot be public).
// Development: a local folder (STORAGE_DIR, default gemini-backend/uploads).
//
// Keys look like "projects/foto-123.webp" or "backups/gemini-….json.gz".
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { config } from '../config';

export interface StoredObject {
  key: string;
  size: number;
  lastModified: Date;
}

export interface ObjectBody {
  body: Readable;
  contentType?: string;
  size?: number;
  lastModified?: Date;
  etag?: string;
}

export interface Storage {
  kind: 'bucket' | 'disk';
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<ObjectBody | null>;
  remove(keys: string[]): Promise<number>;
  list(prefix: string): Promise<StoredObject[]>;
  /** Can the API reach / write the storage? */
  check(): Promise<boolean>;
}

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/;

/** Rejects anything that could escape the storage root. */
export function assertKey(key: string): string {
  if (!KEY_RE.test(key) || key.includes('..') || key.includes('//')) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return key;
}

const CONTENT_TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.gz': 'application/gzip',
  '.json': 'application/json',
};
export const contentTypeFor = (key: string) => CONTENT_TYPES[path.extname(key).toLowerCase()] ?? 'application/octet-stream';

// ---------- Local folder ----------
function diskStorage(root: string): Storage {
  const full = (key: string) => path.join(root, ...assertKey(key).split('/'));

  return {
    kind: 'disk',
    async put(key, data) {
      const file = full(key);
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, data);
    },
    async get(key) {
      let file: string;
      try {
        file = full(key);
      } catch {
        return null;
      }
      try {
        const stat = await fs.promises.stat(file);
        if (!stat.isFile()) return null;
        return {
          body: fs.createReadStream(file),
          contentType: contentTypeFor(key),
          size: stat.size,
          lastModified: stat.mtime,
          etag: `"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`,
        };
      } catch {
        return null;
      }
    },
    async remove(keys) {
      let removed = 0;
      for (const key of keys) {
        try {
          await fs.promises.unlink(full(key));
          removed++;
        } catch {
          // Missing files are not an error
        }
      }
      return removed;
    },
    async list(prefix) {
      const base = path.join(root, ...prefix.split('/').filter(Boolean));
      const found: StoredObject[] = [];
      const walk = async (dir: string) => {
        let entries: fs.Dirent[];
        try {
          entries = await fs.promises.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          const target = path.join(dir, entry.name);
          if (entry.isDirectory()) await walk(target);
          else {
            const stat = await fs.promises.stat(target);
            found.push({ key: path.relative(root, target).split(path.sep).join('/'), size: stat.size, lastModified: stat.mtime });
          }
        }
      };
      await walk(base);
      return found;
    },
    async check() {
      try {
        await fs.promises.mkdir(root, { recursive: true });
        await fs.promises.access(root, fs.constants.W_OK);
        return true;
      } catch (error) {
        console.warn(`[storage] Folder ${root} is not writable:`, error instanceof Error ? error.message : error);
        return false;
      }
    },
  };
}

// ---------- S3-compatible bucket ----------
function bucketStorage(settings: NonNullable<typeof config.storage.s3>): Storage {
  const client = new S3Client({
    region: settings.region,
    endpoint: settings.endpoint,
    forcePathStyle: settings.forcePathStyle,
    credentials: { accessKeyId: settings.accessKeyId as string, secretAccessKey: settings.secretAccessKey as string },
  });
  const Bucket = settings.bucket as string;
  const notFound = (error: unknown) =>
    error instanceof S3ServiceException && (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404);

  return {
    kind: 'bucket',
    async put(key, data, contentType) {
      await client.send(new PutObjectCommand({ Bucket, Key: assertKey(key), Body: data, ContentType: contentType }));
    },
    async get(key) {
      try {
        const out = await client.send(new GetObjectCommand({ Bucket, Key: assertKey(key) }));
        if (!out.Body) return null;
        return {
          body: out.Body as Readable,
          contentType: out.ContentType ?? contentTypeFor(key),
          size: out.ContentLength,
          lastModified: out.LastModified,
          etag: out.ETag,
        };
      } catch (error) {
        if (notFound(error) || (error instanceof Error && error.message.startsWith('Invalid storage key'))) return null;
        throw error;
      }
    },
    async remove(keys) {
      let removed = 0;
      for (let i = 0; i < keys.length; i += 1000) {
        const chunk = keys.slice(i, i + 1000).map((key) => ({ Key: assertKey(key) }));
        if (!chunk.length) continue;
        const out = await client.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: chunk, Quiet: true } }));
        removed += chunk.length - (out.Errors?.length ?? 0);
      }
      return removed;
    },
    async list(prefix) {
      const found: StoredObject[] = [];
      let ContinuationToken: string | undefined;
      do {
        const out = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }));
        for (const item of out.Contents ?? []) {
          if (item.Key) found.push({ key: item.Key, size: item.Size ?? 0, lastModified: item.LastModified ?? new Date(0) });
        }
        ContinuationToken = out.IsTruncated ? out.NextContinuationToken : undefined;
      } while (ContinuationToken);
      return found;
    },
    async check() {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
        return true;
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
        console.warn(`[storage] Bucket "${Bucket}" is not reachable${status ? ` (HTTP ${status})` : ''}:`, error instanceof Error ? error.name : error);
        return false;
      }
    },
  };
}

export const storage: Storage = config.storage.s3 ? bucketStorage(config.storage.s3) : diskStorage(config.paths.storageDir);
