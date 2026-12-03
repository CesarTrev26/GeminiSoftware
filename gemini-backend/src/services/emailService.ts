// Email alerts from the AI chat: the form a visitor fills before chatting,
// and leads detected in the conversation.
import { config } from '../config';
import { lowerFirst, whatsappNumber } from '../utils/text';
import { box, button, buttons, chips, field, formatDateTime, layout, mailto, quote, tel } from './emailTemplates';
import { sendMail, verifyMail } from './mailer';

export interface LeadNotification {
  status: 'HOT_LEAD' | 'POTENTIAL_LEAD';
  conversationId: string;
  visitorName?: string | null;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
  visitorCompany?: string | null;
  /** Chosen in the chat's form */
  visitorInterest?: string | null;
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
    field('Le interesa', lead.visitorInterest),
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

export interface ChatIntakeNotification {
  conversationId: string;
  name: string;
  phone: string;
  interest: string;
  /** Page the chat was opened on */
  source?: string;
}

/** A visitor filled the chat's form: someone to call or message on WhatsApp. */
export async function sendChatIntakeNotification(intake: ChatIntakeNotification): Promise<boolean> {
  const firstName = intake.name.split(' ')[0];
  const conversationUrl = `${config.adminUrl}#conversaciones/${encodeURIComponent(intake.conversationId)}`;
  // "Otro" says nothing about the project
  const interest = intake.interest === 'Otro' ? '' : lowerFirst(intake.interest);
  const greeting = `Hola ${firstName}, te escribimos de ${config.company.name} por tu ${interest ? `interés en ${interest}` : 'consulta en nuestro sitio'}. ¿Tienes unos minutos para platicar de tu proyecto?`;

  const details = [
    field('Nombre', intake.name),
    field('Teléfono', tel(intake.phone), true),
    field('Le interesa', intake.interest),
    field('Página donde abrió el chat', intake.source),
  ].join('');

  return sendMail({
    to: config.email.recipients.leads,
    subject: `💬 Nuevo contacto en el chat: ${intake.name} · ${intake.interest}`,
    html: layout({
      preheader: `${intake.name} dejó su teléfono${interest ? ` y le interesa ${interest}` : ''}.`,
      title: '💬 Nuevo contacto en el chat',
      subtitle: 'Un visitante llenó el formulario para hablar con el asistente',
      body: [
        box('Datos del visitante', details),
        buttons(
          button(`https://wa.me/${whatsappNumber(intake.phone)}?text=${encodeURIComponent(greeting)}`, 'WhatsApp', '#128C7E'),
          button(`tel:${intake.phone.replace(/[^\d+]/g, '')}`, 'Llamar', '#01183D'),
          button(conversationUrl, 'Ver la conversación', '#003799'),
        ),
        `<p style="margin:16px 0 0;color:#6b7280;font-size:13px;text-align:center;">La conversación con el asistente sigue en el panel. Te llegará otra alerta si el visitante muestra intención clara de contratar.</p>`,
        `<p style="margin:8px 0 0;color:#6b7280;font-size:12px;text-align:center;">Recibido el ${formatDateTime()}</p>`,
      ].join(''),
      footerNote: 'Alerta automática del asistente del sitio',
    }),
  });
}

/** Kept for the /api/ai/test-email route. */
export async function testEmailConnection(): Promise<boolean> {
  return (await verifyMail()).ok;
}
