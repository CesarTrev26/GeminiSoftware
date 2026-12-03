import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import sharp from 'sharp';
import slugify from 'slugify';
import { config } from '../config';
import { authenticate, authorize } from '../middleware/auth';
import { storage } from '../services/storage';
import { PROJECTS_PREFIX, variantKeys } from '../services/uploads';

const router = Router();

// Responsive image sizes (the frontend builds its srcset from these suffixes)
const RESPONSIVE_SIZES = [
  { width: 400, suffix: '-sm' },
  { width: 800, suffix: '-md' },
  { width: 1200, suffix: '-lg' },
  { width: 1920, suffix: '' }, // Original/largest size
];

// Files are processed in memory (5 MB max) and written to storage as WebP
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const extOk = /^\.(jpe?g|png|gif|webp)$/i.test(path.extname(file.originalname));
    const typeOk = config.upload.allowedTypes.includes(file.mimetype);
    if (extOk && typeOk) return cb(null, true);
    cb(new Error('Solo se permiten imágenes JPG, PNG, GIF o WebP'));
  },
  limits: {
    fileSize: config.upload.maxFileSize,
    files: 1,
  },
});

/** Turns multer errors into 400s instead of generic 500s. */
function receiveImage(req: Request, res: Response, next: NextFunction) {
  upload.single('image')(req, res, (error: unknown) => {
    if (!error) return next();
    const tooBig = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({
      success: false,
      message: tooBig
        ? `La imagen pesa más de ${Math.round(config.upload.maxFileSize / 1024 / 1024)} MB`
        : error instanceof Error
          ? error.message
          : 'No se pudo recibir la imagen',
    });
  });
}

/** URL-safe unique name: spaces or brackets would break the site's srcset. */
function uniqueBaseName(originalName: string): string {
  const base = slugify(path.basename(originalName, path.extname(originalName)), { lower: true, strict: true }).slice(0, 60) || 'imagen';
  return `${base}-${Date.now()}-${Math.round(Math.random() * 1e9)}`;
}

/** Writes the WebP variants; on failure removes whatever was written. */
async function storeResponsiveImages(input: Buffer, base: string): Promise<Record<string, string>> {
  const urls: Record<string, string> = {};
  const written: string[] = [];
  try {
    for (const size of RESPONSIVE_SIZES) {
      const key = `${PROJECTS_PREFIX}${base}${size.suffix}.webp`;
      const output = await sharp(input)
        .rotate() // apply the EXIF orientation of phone photos
        .resize(size.width, null, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85, effort: 6 })
        .toBuffer();
      await storage.put(key, output, 'image/webp');
      written.push(key);
      urls[size.suffix ? size.suffix.replace('-', '') : 'original'] = `/uploads/${key}`;
    }
    return urls;
  } catch (error) {
    await storage.remove(written).catch(() => undefined);
    throw error;
  }
}

// Upload single image
router.post('/upload', authenticate, authorize('ADMIN', 'EDITOR'), receiveImage, async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No se proporcionó ningún archivo',
      });
    }

    const base = uniqueBaseName(req.file.originalname);
    const responsiveUrls = await storeResponsiveImages(req.file.buffer, base);

    res.json({
      success: true,
      message: 'Imagen subida exitosamente con versiones responsivas',
      data: {
        url: responsiveUrls.original, // Main URL (largest size)
        responsive: responsiveUrls, // All versions
        filename: `${base}.webp`,
        originalName: req.file.originalname,
        size: req.file.size,
      },
    });
  } catch (error) {
    console.error('Error uploading file:', error);
    res.status(500).json({
      success: false,
      message: 'No se pudo procesar la imagen. Prueba con otro archivo.',
    });
  }
});

// Delete image and all its responsive versions
router.delete('/upload/:filename', authenticate, authorize('ADMIN', 'EDITOR'), async (req: Request, res: Response) => {
  try {
    // basename() so an encoded "../" cannot escape the projects folder
    const filename = path.basename(req.params.filename);
    const base = path.basename(filename, path.extname(filename)).replace(/-(sm|md|lg)$/, '');
    if (!/^[A-Za-z0-9._-]+$/.test(base)) {
      return res.status(400).json({ success: false, message: 'Nombre de archivo inválido' });
    }

    const deletedCount = await storage.remove(variantKeys(base));
    if (deletedCount > 0) {
      res.json({
        success: true,
        message: `Eliminadas ${deletedCount} versiones de la imagen`,
      });
    } else {
      res.status(404).json({
        success: false,
        message: 'Archivo no encontrado',
      });
    }
  } catch (error) {
    console.error('Error deleting file:', error);
    res.status(500).json({
      success: false,
      message: 'Error al eliminar la imagen',
    });
  }
});

export default router;
