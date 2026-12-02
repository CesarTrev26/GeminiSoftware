// Email alerts for leads detected in the AI chat.
import { config } from '../config';
import { whatsappNumber } from '../utils/text';
import { box, button, buttons, chips, field, formatDateTime, layout, mailto, quote, tel } from './emailTemplates';
import { sendMail, verifyMail } from './mailer';

export interface LeadNotification {
  status: 'HOT_LEAD' | 'POTENTIAL_LEAD';
  conversationId: string;
  visitorName?: string | null;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
  visitorCompany?: string | null;
  score?: number | null;
  summary?: string | null;
  interests?: string[];
  lastMessage: string;
  messageCount: number;
}

export async function sendLeadNotification(lead: LeadNotification): Promise<boolean> {
  const hot = lead.status === 'HOT_LEAD';
  const who = lead.visitorName || lead.visitorCompany || 'Visitante anónimo';
  const conversationUrl = `${config.adminUrl}#conversaciones/${encodeURIComponent(lead.conversationId)}`;

  const visitor = [
    field('Nombre', lead.visitorName || 'No lo compartió'),
    field('Empresa', lead.visitorCompany),
    lead.visitorEmail ? field('Correo', mailto(lead.visitorEmail), true) : '',
    lead.visitorPhone ? field('Teléfono', tel(lead.visitorPhone), true) : '',
    field('Mensajes del visitante', lead.messageCount),
    typeof lead.score === 'number' ? field('Puntuación del lead', `${lead.score} / 100`) : '',
  ].join('');

  const body = [
    box(hot ? 'Alguien quiere contratar' : 'Visitante con interés', visitor, hot ? '#FF6B6B' : '#FFC107'),
    lead.summary ? box('Resumen de la IA', quote(lead.summary), '#003799') : '',
    lead.interests?.length ? box('Le interesa', chips(lead.interests), '#00D3FF') : '',
    box('Último mensaje', quote(lead.lastMessage.slice(0, 600)), '#003799'),
    buttons(
      button(conversationUrl, 'Ver la conversación', '#003799'),
      lead.visitorPhone ? button(`https://wa.me/${whatsappNumber(lead.visitorPhone)}`, 'WhatsApp', '#128C7E') : '',
      lead.visitorEmail ? button(`mailto:${lead.visitorEmail}`, 'Responder por correo', '#01183D') : '',
    ),
    `<p style="margin:16px 0 0;color:#6b7280;font-size:12px;text-align:center;">Detectado el ${formatDateTime()}</p>`,
  ].join('');

  return sendMail({
    to: config.email.recipients.leads,
    replyTo: lead.visitorEmail || undefined,
    subject: hot ? `🔥 Lead caliente en el chat: ${who}` : `⭐ Lead potencial en el chat: ${who}`,
    html: layout({
      preheader: lead.summary || lead.lastMessage.slice(0, 120),
      title: hot ? '🔥 Nuevo lead caliente' : '⭐ Nuevo lead potencial',
      subtitle: hot ? 'Un visitante del chat mostró intención clara de contratar' : 'Un visitante del chat mostró interés en los servicios',
      accent: hot ? 'hot' : 'warm',
      body,
      footerNote: 'Alerta automática del asistente del sitio',
    }),
  });
}

/** Kept for the /api/ai/test-email route. */
export async function testEmailConnection(): Promise<boolean> {
  return (await verifyMail()).ok;
}
