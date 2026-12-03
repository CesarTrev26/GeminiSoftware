import { Router } from 'express';
import {
  chatIntake,
  chatStream,
  chatWithAI,
  deleteConversation,
  getAIStatus,
  getConversationById,
  getConversationHistory,
  listConversations,
  searchProjects,
  updateConversationStatus,
} from '../controllers/aiController';
import { authenticate, authorize } from '../middleware/auth';
import { chatLimiter, formLimiter, searchLimiter } from '../middleware/rateLimits';
import { testEmailConnection } from '../services/emailService';

const router = Router();

// Public: website chat widget
router.post('/chat/intake', formLimiter, chatIntake); // name, phone, interest (emails the team)
router.post('/chat', chatLimiter, chatWithAI); // one JSON answer
router.post('/chat/stream', chatLimiter, chatStream); // Server-Sent Events
router.get('/history/:sessionId', getConversationHistory);

// Public: project search box (keywords, no AI call)
router.post('/search', searchLimiter, searchProjects);

// Admin
router.get('/status', authenticate, authorize('ADMIN', 'EDITOR'), getAIStatus);
router.get('/conversations', authenticate, authorize('ADMIN', 'EDITOR'), listConversations);
router.get('/conversations/:id', authenticate, authorize('ADMIN', 'EDITOR'), getConversationById);
router.patch('/conversations/:id', authenticate, authorize('ADMIN', 'EDITOR'), updateConversationStatus);
router.delete('/conversations/:id', authenticate, authorize('ADMIN'), deleteConversation);

// Admin: checks the SMTP connection used for lead alerts
router.get('/test-email', authenticate, authorize('ADMIN'), async (_req, res) => {
  const ok = await testEmailConnection();
  return res.status(ok ? 200 : 500).json({
    success: ok,
    message: ok
      ? 'El correo está configurado correctamente: recibirás las alertas de leads.'
      : 'No se pudo conectar con el servidor de correo. Revisa SMTP_HOST, SMTP_USER y SMTP_PASS.',
  });
});

export default router;
