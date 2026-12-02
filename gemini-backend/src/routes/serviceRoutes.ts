import { Router } from 'express';
import {
  getAllServices,
  getServiceBySlug,
  createService,
  updateService,
  deleteService,
} from '../controllers/serviceController';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();

// Public routes
router.get('/', getAllServices);
router.get('/:slug', getServiceBySlug);

// Protected routes (admin only)
router.post('/', authenticate, authorize('ADMIN', 'EDITOR'), createService);
router.put('/:id', authenticate, authorize('ADMIN', 'EDITOR'), updateService);
router.delete('/:id', authenticate, authorize('ADMIN'), deleteService);

export default router;
