import { Router } from 'express';
import { getSystemStatus, runBackup, testEmail } from '../controllers/systemController';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();

router.get('/status', authenticate, authorize('ADMIN', 'EDITOR'), getSystemStatus);
router.post('/backup', authenticate, authorize('ADMIN'), runBackup);
router.post('/test-email', authenticate, authorize('ADMIN'), testEmail);

export default router;
