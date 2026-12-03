import { Router, Request, Response } from 'express';
import projectRoutes from './projectRoutes';
import contactRoutes from './contactRoutes';
import authRoutes from './authRoutes';
import serviceRoutes from './serviceRoutes';
import uploadRoutes from './uploadRoutes';
import aiRoutes from './aiRoutes';
import quoteRoutes from './quoteRoutes';
import systemRoutes from './systemRoutes';
import { getStats } from '../controllers/statsController';
import { authenticate, authorize } from '../middleware/auth';
import { config } from '../config';
import { pingDatabase } from '../lib/prisma';

const router = Router();

router.use('/projects', projectRoutes);
router.use('/contacts', contactRoutes);
router.use('/auth', authRoutes);
router.use('/services', serviceRoutes);
router.use('/ai', aiRoutes);
router.use('/quotes', quoteRoutes);
router.use('/system', systemRoutes);
router.use('/', uploadRoutes);

// Counts for the admin overview
router.get('/stats', authenticate, authorize('ADMIN', 'EDITOR'), getStats);

/**
 * Health check used by Railway before switching traffic to a new deploy.
 * 503 when the database cannot be queried.
 */
export async function health(_req: Request, res: Response) {
  const database = await pingDatabase();
  res.status(database ? 200 : 503).json({
    success: database,
    status: database ? 'ok' : 'degraded',
    message: database ? 'Gemini Software API is running' : 'Database unavailable',
    database: database ? 'ok' : 'error',
    version: config.version,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

router.get('/health', health);

export default router;
