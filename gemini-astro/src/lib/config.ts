// Single source of truth for URLs and contact details.
// PUBLIC_API_URL comes from .env (dev) / .env.production (build) and is inlined
// by Vite in both server code and client scripts.
const envUrl = import.meta.env.PUBLIC_API_URL as string | undefined;

export const API_URL = (
  envUrl || (import.meta.env.DEV ? 'http://localhost:3001/api' : 'https://gemini-backend.fly.dev/api')
).replace(/\/+$/, '');

/** Backend origin without the /api suffix. Uploaded images are served from here. */
export const API_ORIGIN = API_URL.replace(/\/api$/, '');

export const SITE_URL = 'https://geminisoftware.mx';
export const CONTACT_EMAIL = 'contact@geminisoftware.mx';
export const PHONE_DISPLAY = '+52 81 3660 0062';
export const WHATSAPP_NUMBER = '528136600062';

export const whatsappLink = (text?: string): string =>
  `https://wa.me/${WHATSAPP_NUMBER}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

export const SOCIAL = {
  instagram: 'https://www.instagram.com/gemini_software?igsh=MXQ3a2gzdGo1dmNqcQ==',
  linkedin: 'https://www.linkedin.com/company/gemini-sftwre/',
  facebook: 'https://www.facebook.com/share/16r12w8BBK/?mibextid=wwXIfr',
};
