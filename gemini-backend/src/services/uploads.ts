// Uploaded project images: where they live, how they are served and how
// unused ones are removed. Files are kept in `storage` (Railway bucket in
// production, local folder in development) under "projects/".
import type { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { storage } from './storage';

export const PROJECTS_PREFIX = 'projects/';

/** Variants written by the upload route for every image. */
export const VARIANT_SUFFIXES = ['', '-sm', '-md', '-lg'] as const;

/** Name without folder, size suffix or extension: "foto-123-456". */
export function baseNameOf(url: string): string | null {
  const match = url.match(/\/uploads\/projects\/([^/?#]+)$/);
  if (!match) return null;
  let file: string;
  try {
    file = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9._-]+$/.test(file)) return null;
  return file.replace(/\.[a-z0-9]+$/i, '').replace(/-(sm|md|lg)$/, '');
}

export const variantKeys = (base: string) => VARIANT_SUFFIXES.map((suffix) => `${PROJECTS_PREFIX}${base}${suffix}.webp`);

/**
 * Deletes the files of images no project uses any more. An image still
 * referenced by any project (for example a copy) is kept.
 */
export async function removeUnusedImages(urls: string[]): Promise<number> {
  const bases = [...new Set(urls.map(baseNameOf).filter((base): base is string => Boolean(base)))];
  let removed = 0;
  for (const base of bases) {
    const needle = `/uploads/projects/${base}`;
    const [inGallery, asThumbnail] = await Promise.all([
      prisma.projectImage.count({ where: { url: { contains: needle } } }),
      prisma.project.count({ where: { thumbnail: { contains: needle } } }),
    ]);
    if (inGallery > 0 || asThumbnail > 0) continue;
    removed += await storage.remove(variantKeys(base));
  }
  if (removed) console.log(`[uploads] Removed ${removed} unused image file(s)`);
  return removed;
}

/** Files and bytes under projects/ (system status card). */
export async function uploadsSize(): Promise<{ files: number; bytes: number }> {
  const objects = await storage.list(PROJECTS_PREFIX);
  return { files: objects.length, bytes: objects.reduce((sum, item) => sum + item.size, 0) };
}

/**
 * GET /uploads/projects/<file>: streams an image from storage. Only the
 * projects/ folder is public (backups live in the same storage). File names
 * are unique per upload, so browsers may cache them for a year.
 */
export async function serveUpload(req: Request, res: Response): Promise<void> {
  // The part after /uploads/ (mounted as app.get('/uploads/*')), already decoded
  const key = String((req.params as Record<string, string | undefined>)[0] ?? '');
  if (!/^projects\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(key)) {
    res.status(404).end();
    return;
  }
  try {
    const object = await storage.get(key);
    if (!object) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (object.etag) res.setHeader('ETag', object.etag);
    if (object.lastModified) res.setHeader('Last-Modified', object.lastModified.toUTCString());
    if (object.etag && req.headers['if-none-match'] === object.etag) {
      object.body.destroy();
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Type', object.contentType ?? 'application/octet-stream');
    if (object.size !== undefined) res.setHeader('Content-Length', String(object.size));
    object.body.on('error', () => res.destroy());
    object.body.pipe(res);
  } catch (error) {
    console.error('[uploads] Could not read', key, error);
    if (!res.headersSent) res.status(502).end();
  }
}
