// Where uploaded images live and how unused ones are removed.
//
// Files must be on persistent storage: on Fly.io that is the /data volume
// (config.paths.uploadsDir). The container's own disk is replaced on every
// deploy, which is how uploads used to disappear.
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { prisma } from '../lib/prisma';

export const uploadsDir = config.paths.uploadsDir;
export const projectUploadsDir = path.join(uploadsDir, 'projects');

/** Variants written by the upload route for every image. */
export const VARIANT_SUFFIXES = ['', '-sm', '-md', '-lg'] as const;

export function ensureUploadDirs(): void {
  fs.mkdirSync(projectUploadsDir, { recursive: true });
}

/** Name without directory, size suffix or extension: "foto-123-456". */
function baseNameOf(url: string): string | null {
  const match = url.match(/\/uploads\/projects\/([^/?#]+)$/);
  if (!match) return null;
  const file = path.basename(decodeURIComponent(match[1]));
  return file.replace(/\.[a-z0-9]+$/i, '').replace(/-(sm|md|lg)$/, '');
}

/**
 * Deletes the files of images that no project uses any more. Only files inside
 * the uploads folder are touched, and an image still referenced by any
 * project (for example a copy) is kept.
 */
export async function removeUnusedImages(urls: string[]): Promise<number> {
  const bases = [...new Set(urls.map(baseNameOf).filter((base): base is string => Boolean(base)))];
  let removed = 0;
  for (const base of bases) {
    const stillUsed = await prisma.projectImage.count({ where: { url: { contains: `/uploads/projects/${base}` } } });
    const usedAsThumbnail = await prisma.project.count({ where: { thumbnail: { contains: `/uploads/projects/${base}` } } });
    if (stillUsed > 0 || usedAsThumbnail > 0) continue;
    for (const suffix of VARIANT_SUFFIXES) {
      const file = path.join(projectUploadsDir, `${base}${suffix}.webp`);
      // path.join + basename above keep this inside the uploads folder
      if (file.startsWith(projectUploadsDir) && fs.existsSync(file)) {
        try {
          fs.unlinkSync(file);
          removed++;
        } catch (error) {
          console.warn(`[uploads] Could not delete ${file}:`, error);
        }
      }
    }
  }
  if (removed) console.log(`[uploads] Removed ${removed} unused image file(s)`);
  return removed;
}

/** Bytes used by the uploads folder (for the system status card). */
export function uploadsSize(): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        files++;
        bytes += fs.statSync(full).size;
      }
    }
  };
  walk(uploadsDir);
  return { files, bytes };
}
