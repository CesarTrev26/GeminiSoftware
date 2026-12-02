// Per-route limits on top of the global 500 requests / 15 min. They protect
// the endpoints that send email, call the paid AI model or check passwords.
import rateLimit from 'express-rate-limit';

const tooMany = (message: string) => ({ success: false, message, error: message });

/** Login: slows down password guessing. Successful logins do not count. */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: tooMany('Demasiados intentos de inicio de sesión. Espera 15 minutos e intenta de nuevo.'),
});

/** Contact form and quote questionnaire: each one sends emails. */
export const formLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: tooMany('Has enviado demasiados formularios. Intenta de nuevo más tarde o escríbenos por WhatsApp.'),
});

/** AI chat messages per visitor IP. */
export const chatLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: tooMany('Has enviado muchos mensajes seguidos. Espera unos minutos y vuelve a intentarlo.'),
});

/** Project search (no AI call, but it is public). */
export const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: tooMany('Demasiadas búsquedas. Espera un momento.'),
});
