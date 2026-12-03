// Email alerts from the AI chat: the form a visitor fills before chatting,
// and leads detected in the conversation.
import { config } from '../config';
import { escapeHtml, lowerFirst, whatsappNumber } from '../utils/text';
import { actions, bubble, button, card, chips, formatDateTime, layout, mailto, note, quote, rows, stats, tel } from './emailTemplates';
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
  const accent = hot ? 'hot' : 'warm';
  const who = lead.visitorName || lead.visitorCompany || 'Visitante anónimo';
  const conversationUrl = `${config.adminUrl}#conversaciones/${encodeURIComponent(lead.conversationId)}`;
  const score = typeof lead.score === 'number' ? Math.min(Math.max(Math.round(lead.score), 0), 100) : null;

  const hero = [
    stats(
      [
        score === null
          ? { label: 'Puntuación', value: null }
          : { label: 'Puntuación', value: `${score}<span style="color:#8d9ab3;font-weight:500;"> / 100</span>`, html: true, meter: score },
        { label: 'Mensajes', value: lead.messageCount },
        { label: 'Le interesa', value: lead.visitorInterest || lead.interests?.[0] || null },
      ],
      accent,
    ),
    actions(
      button(conversationUrl, 'Ver la conversación'),
      lead.visitorPhone ? button(`https://wa.me/${whatsappNumber(lead.visitorPhone)}`, 'WhatsApp', 'whatsapp') : '',
      lead.visitorEmail ? button(`mailto:${lead.visitorEmail}`, 'Enviar correo', 'ghost') : '',
    ),
  ].join('');

  const body = [
    lead.summary ? card('Resumen de la IA', quote(lead.summary)) : '',
    card('Último mensaje', bubble(lead.lastMessage.slice(0, 600), `${who} · en el chat del sitio`)),
    card(
      'Datos del visitante',
      rows([
        ['Nombre', lead.visitorName || 'No lo compartió'],
        ['Empresa', lead.visitorCompany],
        ['Correo', lead.visitorEmail ? mailto(lead.visitorEmail) : null, true],
        ['Teléfono', lead.visitorPhone ? tel(lead.visitorPhone) : null, true],
      ]),
    ),
    // One topic is already in the hero
    (lead.interests?.length ?? 0) > 1 ? card('Temas de la conversación', chips(lead.interests ?? [])) : '',
    note(`Detectado el ${escapeHtml(formatDateTime())}`),
  ].join('');

  return sendMail({
    to: config.email.recipients.leads,
    replyTo: lead.visitorEmail || undefined,
    subject: hot ? `🔥 Lead caliente en el chat: ${who}` : `⭐ Lead potencial en el chat: ${who}`,
    html: layout({
      preheader: lead.summary || lead.lastMessage.slice(0, 120),
      eyebrow: hot ? 'Lead caliente · Asistente IA' : 'Lead potencial · Asistente IA',
      title: hot ? [{ accent: who }, ' quiere contratar'] : [{ accent: who }, ' mostró interés'],
      lead: hot
        ? 'Un visitante del chat mostró intención clara de contratar. Es buen momento para contactarlo.'
        : 'Un visitante del chat mostró interés en los servicios.',
      accent,
      hero,
      body,
      audience: 'team',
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

  const hero = [
    stats([
      { label: 'Teléfono', value: tel(intake.phone, true), html: true },
      { label: 'Le interesa', value: intake.interest },
    ]),
    actions(
      button(`https://wa.me/${whatsappNumber(intake.phone)}?text=${encodeURIComponent(greeting)}`, 'Escribir por WhatsApp', 'whatsapp'),
      button(`tel:${intake.phone.replace(/[^\d+]/g, '')}`, 'Llamar', 'ghost'),
      button(conversationUrl, 'Ver la conversación', 'ghost'),
    ),
  ].join('');

  return sendMail({
    to: config.email.recipients.leads,
    subject: `💬 Nuevo contacto en el chat: ${intake.name} · ${intake.interest}`,
    html: layout({
      preheader: `${intake.name} dejó su teléfono${interest ? ` y le interesa ${interest}` : ''}.`,
      eyebrow: 'Nuevo contacto · Chat del sitio',
      title: [{ accent: intake.name }, ' dejó sus datos en el chat'],
      lead: 'Llenó el formulario para hablar con el asistente. El mensaje de WhatsApp ya va escrito con su nombre y su interés.',
      hero,
      body: [
        card(
          'Datos del visitante',
          rows([
            ['Nombre', intake.name],
            ['Teléfono', tel(intake.phone), true],
            ['Le interesa', intake.interest],
            ['Abrió el chat en', intake.source],
          ]),
        ),
        note(
          `La conversación con el asistente sigue en el panel. Te llegará otra alerta si el visitante muestra intención clara de contratar.<br>Recibido el ${escapeHtml(formatDateTime())}`,
        ),
      ].join(''),
      audience: 'team',
      footerNote: 'Alerta automática del asistente del sitio',
    }),
  });
}

/** Kept for the /api/ai/test-email route. */
export async function testEmailConnection(): Promise<boolean> {
  return (await verifyMail()).ok;
}
