// The short form the chat shows before the first message: name, phone and
// what the visitor is interested in. Saved on the conversation, used by the
// assistant to address the visitor, and emailed to the team once.
import { prisma } from '../../lib/prisma';
import { cleanString } from '../../utils/text';
import { sendChatIntakeNotification } from '../emailService';
import { ChatInputError, SESSION_ID_RE } from './chat';
import type { ChatRequestMeta } from './chat';

/** The choices in the form. The widget (gemini-astro/src/components/AIChat.tsx) shows the same list. */
export const CHAT_INTERESTS = [
  'Sitio web',
  'Tienda en línea',
  'App móvil',
  'Software a medida',
  'Marketing digital',
  'Diseño UI/UX',
  'Mantenimiento o soporte',
  'Otro',
] as const;

export interface ChatIntake {
  sessionId: string;
  name: string;
  phone: string;
  interest: (typeof CHAT_INTERESTS)[number];
}

/** A person's name: letters, spaces and a few separators, on one line. */
export function cleanName(value: unknown): string | undefined {
  const name = cleanString(value, 200)
    ?.replace(/[^\p{L}\p{M} .'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return name && /\p{L}.*\p{L}/u.test(name) ? name : undefined;
}

/**
 * A phone number as typed, if it has 10 to 15 digits and only the usual
 * separators. Mexican numbers are 10 digits; with +52 they are 12.
 */
export function cleanPhone(value: unknown): string | undefined {
  const phone = cleanString(value, 40)?.replace(/\s+/g, ' ');
  if (!phone || !/^\+?[\d\s().-]+$/.test(phone)) return undefined;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? phone : undefined;
}

/** Validates the form; throws ChatInputError with a message for the visitor. */
export function parseIntake(body: unknown): ChatIntake {
  const input = (body ?? {}) as Record<string, unknown>;
  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
  if (!SESSION_ID_RE.test(sessionId)) throw new ChatInputError('SessionId inválido');

  const name = cleanName(input.name);
  if (!name) throw new ChatInputError('Escribe tu nombre.');
  const phone = cleanPhone(input.phone);
  if (!phone) throw new ChatInputError('Escribe un teléfono de 10 dígitos (o con clave de país).');
  const interest = CHAT_INTERESTS.find((item) => item === input.interest);
  if (!interest) throw new ChatInputError('Elige en qué estás interesado.');

  return { sessionId, name, phone, interest };
}

/** How many hours a repeated form from the same phone is not emailed again. */
const REPEAT_WINDOW_HOURS = 24;

/** "+52 (81) 1234-5678" and "81 1234 5678" are the same number: compare the last 10 digits. */
export const samePhone = (a: string, b: string): boolean => {
  const tail = (phone: string) => phone.replace(/\D/g, '').slice(-10);
  return tail(a).length === 10 && tail(a) === tail(b);
};

/**
 * Saves the form on the session's conversation (creating it if needed) and
 * emails the team in the background. Returns the conversation id.
 */
export async function saveIntake(intake: ChatIntake, meta: ChatRequestMeta): Promise<string> {
  const now = new Date();
  const details = {
    visitorName: intake.name,
    visitorPhone: intake.phone,
    visitorInterest: intake.interest,
    intakeAt: now,
  };
  const existing = await prisma.chatConversation.findUnique({ where: { sessionId: intake.sessionId } });
  const conversation = existing
    ? await prisma.chatConversation.update({ where: { id: existing.id }, data: details })
    : await prisma.chatConversation.create({
        data: {
          sessionId: intake.sessionId,
          ...details,
          userAgent: cleanString(meta.userAgent, 300),
          ip: meta.ip,
          source: cleanString(meta.referer, 300),
        },
      });

  // One email per person: not again when this conversation already sent one,
  // or when the same phone filled the form recently (e.g. "Nueva conversación")
  if (!existing?.intakeAt) {
    void notifyTeam(conversation.id, intake, cleanString(meta.referer, 300), now);
  }
  return conversation.id;
}

async function notifyTeam(conversationId: string, intake: ChatIntake, source: string | undefined, now: Date): Promise<void> {
  try {
    // Recent forms the team was emailed about (few a day: the numbers,
    // typed in any format, are compared here)
    const recent = await prisma.chatConversation.findMany({
      where: {
        id: { not: conversationId },
        visitorPhone: { not: null },
        notifiedStatus: { in: ['POTENTIAL_LEAD', 'HOT_LEAD'] },
        intakeAt: { gte: new Date(now.getTime() - REPEAT_WINDOW_HOURS * 60 * 60 * 1000) },
      },
      select: { visitorPhone: true },
    });
    const repeated = recent.some((other) => samePhone(other.visitorPhone ?? '', intake.phone));

    const sent =
      repeated ||
      (await sendChatIntakeNotification({
        conversationId,
        name: intake.name,
        phone: intake.phone,
        interest: intake.interest,
        source,
      }));
    // The team already knows about this visitor: the lead analysis only
    // emails again if the conversation becomes a hot lead
    if (sent) {
      await prisma.chatConversation.updateMany({
        where: { id: conversationId, OR: [{ notifiedStatus: null }, { notifiedStatus: 'ACTIVE' }] },
        data: { notifiedStatus: 'POTENTIAL_LEAD' },
      });
    }
  } catch (error) {
    console.error('[chat] Intake notification failed:', error);
  }
}
