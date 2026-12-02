import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import slugify from 'slugify';
import { config } from '../config';
import { authenticate, authorize } from '../middleware/auth';
import { ensureUploadDirs, projectUploadsDir, VARIANT_SUFFIXES } from '../services/uploads';

const router = Router();

ensureUploadDirs();

// Responsive image sizes (the frontend builds its srcset from these suffixes)
const RESPONSIVE_SIZES = [
  { width: 400, suffix: '-sm' },
  { width: 800, suffix: '-md' },
  { width: 1200, suffix: '-lg' },
  { width: 1920, suffix: '' }, // Original/largest size
];

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, projectUploadsDir);
  },
  filename: (_req, file, cb) => {
    // Unique, URL-safe name: spaces or brackets in a file name would break
    // the srcset attribute on the site
    const ext = path.extname(file.originalname).toLowerCase();
    const base = slugify(path.basename(file.originalname, path.extname(file.originalname)), { lower: true, strict: true }).slice(0, 60) || 'imagen';
    cb(null, `${base}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  },
});

const upload = multer({
  storage,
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

/** Writes the WebP variants and removes the uploaded original. */
async function generateResponsiveImages(filePath: string): Promise<Record<string, string>> {
  const ext = path.extname(filePath);
  const nameWithoutExt = path.basename(filePath, ext);
  const dir = path.dirname(filePath);
  const responsiveUrls: Record<string, string> = {};

  try {
    // Read into memory first: for .webp uploads the largest output has the
    // same path as the input, and sharp cannot read and write one file
    const inputBuffer = await fs.promises.readFile(filePath);

    for (const size of RESPONSIVE_SIZES) {
      const outputFilename = `${nameWithoutExt}${size.suffix}.webp`;
      await sharp(inputBuffer)
        .rotate() // apply the EXIF orientation of phone photos
        .resize(size.width, null, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85, effort: 6 })
        .toFile(path.join(dir, outputFilename));

      const sizeKey = size.suffix ? size.suffix.replace('-', '') : 'original';
      responsiveUrls[sizeKey] = `/uploads/projects/${outputFilename}`;
    }

    if (ext.toLowerCase() !== '.webp') {
      await fs.promises.unlink(filePath);
    }
    return responsiveUrls;
  } catch (error) {
    console.error('Error generating responsive images:', error);
    // Do not leave the original or half-written variants behind
    for (const file of [filePath, ...VARIANT_SUFFIXES.map((suffix) => path.join(dir, `${nameWithoutExt}${suffix}.webp`))]) {
      await fs.promises.unlink(file).catch(() => undefined);
    }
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

    const responsiveUrls = await generateResponsiveImages(path.join(projectUploadsDir, req.file.filename));

    res.json({
      success: true,
      message: 'Imagen subida exitosamente con versiones responsivas',
      data: {
        url: responsiveUrls.original, // Main URL (largest size)
        responsive: responsiveUrls, // All versions
        filename: req.file.filename,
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
router.delete('/upload/:filename', authenticate, authorize('ADMIN', 'EDITOR'), (req: Request, res: Response) => {
  try {
    // basename() so an encoded "../" cannot escape the uploads directory
    const filename = path.basename(req.params.filename);
    const ext = path.extname(filename);
    const nameWithoutExt = path.basename(filename, ext).replace(/-(sm|md|lg)$/, '');

    let deletedCount = 0;
    const candidates = [...VARIANT_SUFFIXES.map((suffix) => `${nameWithoutExt}${suffix}.webp`), filename];
    for (const candidate of new Set(candidates)) {
      const filePath = path.join(projectUploadsDir, candidate);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        deletedCount++;
      }
    }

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
