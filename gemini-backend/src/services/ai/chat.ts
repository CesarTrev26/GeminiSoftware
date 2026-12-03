// One chat turn: validate, store the visitor message, build the model input,
// store the reply, pick project cards and next-step buttons, then analyse the
// lead in the background. Used by both the JSON and the streaming endpoints.
import type { Content } from '@google/genai';
import { config } from '../../config';
import { prisma } from '../../lib/prisma';
import { cleanString, fold, isEmail, whatsappNumber } from '../../utils/text';
import type { GenerateResult } from './gemini';
import { findProjects, getKnowledge, projectCard, projectsMentioned } from './knowledge';
import type { Knowledge } from './knowledge';
import { scheduleLeadAnalysis } from './leads';
import { chatInstruction } from './prompts';

export const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,100}$/;
export const MAX_MESSAGE_LENGTH = 2000;

export interface ChatRequestMeta {
  ip?: string;
  userAgent?: string;
  referer?: string;
}

export interface ChatAction {
  type: 'link' | 'whatsapp';
  label: string;
  href: string;
}

export interface ChatResult {
  message: string;
  projects?: ReturnType<typeof projectCard>[];
  actions?: ChatAction[];
  sessionId: string;
  isAI: boolean;
}

export interface PreparedChat {
  conversationId: string;
  sessionId: string;
  message: string;
  knowledge: Knowledge;
  systemInstruction: string;
  contents: Content[];
  /** Set when the reply must not come from the model (limit reached) */
  cannedReply?: string;
}

export class ChatInputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ChatInputError';
    this.status = status;
  }
}

/** Gemini expects user/model turns; consecutive turns of one role are merged. */
export function toContents(history: Array<{ role: string; content: string }>, message: string): Content[] {
  const contents: Content[] = [];
  for (const item of [...history, { role: 'user', content: message }]) {
    const role = item.role === 'user' ? 'user' : 'model';
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts = [{ text: `${last.parts?.[0]?.text ?? ''}\n\n${item.content}` }];
    } else {
      contents.push({ role, parts: [{ text: item.content }] });
    }
  }
  // A conversation must start with the visitor
  while (contents.length && contents[0].role !== 'user') contents.shift();
  return contents;
}

export async function prepareChat(body: unknown, meta: ChatRequestMeta): Promise<PreparedChat> {
  const input = (body ?? {}) as Record<string, unknown>;
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
  if (!message) throw new ChatInputError('Mensaje inválido');
  if (message.length > MAX_MESSAGE_LENGTH) throw new ChatInputError(`Mensaje demasiado largo (máximo ${MAX_MESSAGE_LENGTH} caracteres)`);
  if (!SESSION_ID_RE.test(sessionId)) throw new ChatInputError('SessionId inválido');

  const visitorName = cleanString(input.visitorName, 120);
  const visitorEmail = cleanString(input.visitorEmail, 254);
  const knowledge = await getKnowledge();

  let conversation = await prisma.chatConversation.findUnique({ where: { sessionId } });
  if (!conversation) {
    conversation = await prisma.chatConversation.create({
      data: {
        sessionId,
        visitorName,
        visitorEmail: visitorEmail && isEmail(visitorEmail) ? visitorEmail.toLowerCase() : undefined,
        userAgent: cleanString(meta.userAgent, 300),
        ip: meta.ip,
        source: cleanString(meta.referer, 300),
      },
    });
  }

  const [history, userMessages] = await Promise.all([
    prisma.chatMessage.findMany({
      where: { conversationId: conversation.id, role: { in: ['user', 'assistant'] } },
      orderBy: { createdAt: 'desc' },
      take: config.ai.historyMessages,
      select: { role: true, content: true },
    }),
    prisma.chatMessage.count({ where: { conversationId: conversation.id, role: 'user' } }),
  ]);

  await prisma.chatMessage.create({
    data: { conversationId: conversation.id, role: 'user', content: message },
  });
  await prisma.chatConversation.update({
    where: { id: conversation.id },
    data: { lastMessageAt: new Date() },
  });

  const prepared: PreparedChat = {
    conversationId: conversation.id,
    sessionId,
    message,
    knowledge,
    // The form fields only (not what the lead analysis guessed from messages)
    systemInstruction: chatInstruction(
      knowledge,
      conversation.intakeAt
        ? { name: conversation.visitorName, interest: conversation.visitorInterest, hasPhone: Boolean(conversation.visitorPhone) }
        : undefined,
    ),
    contents: toContents(history.reverse(), message),
  };
  if (userMessages >= config.ai.maxUserMessages) {
    prepared.cannedReply = `Esta conversación ya es bastante larga 🙂. Para seguir con más detalle, escríbenos por WhatsApp al ${config.company.whatsapp} o a ${config.company.email}, y con gusto te atiende alguien del equipo.`;
  }
  return prepared;
}

/** Canned answer when the model is unavailable (same spirit as before). */
export function fallbackReply(message: string, knowledge: Knowledge): string {
  const text = fold(message);
  const c = config.company;
  if (/^(hola|buen[oa]s|hi|hello|hey|que tal)\b/.test(text)) {
    return `¡Hola! 👋 Soy el asistente de ${c.name}. ¿En qué puedo ayudarte? Puedo contarte sobre desarrollo web, apps móviles, software a medida o marketing digital, y mostrarte proyectos del portafolio.`;
  }
  if (/precio|costo|cotiz|presupuesto|cuanto cuesta|cuanto cobran/.test(text)) {
    return `Cada proyecto es diferente, así que no manejamos precios fijos. 💡 Para una cotización precisa puedes llenar el cuestionario en ${c.website}/cotizar, escribir a ${c.email} o enviarnos un WhatsApp al ${c.whatsapp}.`;
  }
  if (/contact|whatsapp|telefono|correo|email|llamar|llamada|reunion/.test(text)) {
    return `Puedes contactarnos por WhatsApp al ${c.whatsapp}, por correo a ${c.email} o desde ${c.website}/contacto. Nuestro horario es ${c.hours}.`;
  }
  const projects = findProjects(message, knowledge.projects, 3);
  if (projects.length) {
    return `Estos proyectos de nuestro portafolio se parecen a lo que buscas:\n${projects.map((p) => `- **${p.title}** (${p.category})`).join('\n')}\n\n¿Te gustaría saber más de alguno?`;
  }
  if (/servicio|que hacen|ofrecen/.test(text)) {
    const list = knowledge.services.length ? knowledge.services.map((s) => `- **${s.title}**`).join('\n') : '- **Desarrollo web**\n- **E-commerce**\n- **Software a medida**\n- **Apps móviles**\n- **Marketing digital**';
    return `En ${c.name} ofrecemos:\n${list}\n\n¿Cuál te interesa?`;
  }
  return `Gracias por tu mensaje. ¿Me cuentas un poco más de lo que buscas? También puedes escribirnos por WhatsApp al ${c.whatsapp} para hablar con el equipo.`;
}

const ASKS_FOR_EXAMPLES = /proyecto|portafolio|portfolio|ejemplo|trabajos|casos|han hecho|clientes|muestr/;
const ASKS_FOR_PRICE = /precio|costo|cotiz|presupuesto|cuanto cuesta|cuanto cobran|tarifa/;
const ASKS_FOR_CONTACT = /contact|whatsapp|llamada|llamar|reunion|agendar|hablar con|asesor|telefono/;

/** Buttons under the reply for the next step. */
export function nextActions(message: string): ChatAction[] {
  const text = fold(message);
  const c = config.company;
  const whatsapp: ChatAction = {
    type: 'whatsapp',
    label: 'Escribir por WhatsApp',
    href: `https://wa.me/${whatsappNumber(c.whatsapp)}?text=${encodeURIComponent('Hola, vengo del chat del sitio web y me gustaría más información.')}`,
  };
  if (ASKS_FOR_PRICE.test(text)) return [{ type: 'link', label: 'Cotizar mi proyecto', href: '/cotizar' }, whatsapp];
  if (ASKS_FOR_CONTACT.test(text)) return [whatsapp, { type: 'link', label: 'Formulario de contacto', href: '/contacto' }];
  return [];
}

/** Stores the reply and builds what the widget shows. */
export async function finishChat(prepared: PreparedChat, reply: string, generated: GenerateResult | null): Promise<ChatResult> {
  const { knowledge } = prepared;
  let projects = projectsMentioned(reply, knowledge.projects, 3);
  if (!projects.length && ASKS_FOR_EXAMPLES.test(fold(prepared.message))) {
    projects = findProjects(prepared.message, knowledge.projects, 3);
  }
  const actions = nextActions(prepared.message);

  await prisma.chatMessage.create({
    data: {
      conversationId: prepared.conversationId,
      role: 'assistant',
      content: reply,
      projects: projects.length ? JSON.stringify(projects.map((p) => p.slug)) : null,
      model: generated?.model ?? 'fallback',
      latencyMs: generated?.latencyMs,
      tokensIn: generated?.tokensIn,
      tokensOut: generated?.tokensOut,
    },
  });
  await prisma.chatConversation.update({
    where: { id: prepared.conversationId },
    data: { lastMessageAt: new Date() },
  });

  scheduleLeadAnalysis(prepared.conversationId);

  return {
    message: reply,
    projects: projects.length ? projects.map(projectCard) : undefined,
    actions: actions.length ? actions : undefined,
    sessionId: prepared.sessionId,
    isAI: Boolean(generated),
  };
}
