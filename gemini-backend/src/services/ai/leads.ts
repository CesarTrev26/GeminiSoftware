// Lead scoring for chat conversations.
//
// After each visitor message the conversation is analysed in the background
// (it never delays the reply). The model returns structured JSON; when the AI
// is unavailable a keyword heuristic is used instead. The status only moves
// up (ACTIVE → POTENTIAL_LEAD → HOT_LEAD) and each level emails the team once.
import { config } from '../../config';
import { LEAD_RANK } from '../../constants/statuses';
import { prisma } from '../../lib/prisma';
import { cleanString, findEmail, findPhone, fold, isEmail, parseList } from '../../utils/text';
import { sendLeadNotification } from '../emailService';
import { generate, isAIConfigured } from './gemini';
import { LEAD_INSTRUCTION, LEAD_SCHEMA, LEAD_STATUSES } from './prompts';

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export interface LeadAnalysis {
  status: LeadStatus;
  score: number;
  summary: string;
  interests: string[];
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  source: 'ai' | 'heuristic';
}

const HIRE = /\b(cotiza\w*|presupuesto|precio|costo|cu[aá]nto (cuesta|cobran|sale)|contrat\w*|agend\w*|llamada|reuni[oó]n|junta|propuesta|cu[aá]ndo (podemos|podr[ií]an) empezar)\b/i;
const NEED = /\b(necesito|necesitamos|quiero|queremos|busco|buscamos|me interesa|nos interesa|requiero|requerimos|quisiera|me gustar[ií]a|planeo|tengo un (proyecto|negocio|idea))\b/i;
const PRODUCT = /\b(sitio|p[aá]gina|web|landing|tienda|e-?commerce|shopify|app|aplicaci[oó]n|sistema|software|crm|erp|plataforma|portal|marketing|seo|redes sociales|dise[nñ]o)\b/i;

/** Rule-based fallback, also used to fill contact details the model missed. */
export function heuristicLead(userMessages: string[]): LeadAnalysis {
  const all = userMessages.join('\n');
  const email = findEmail(all);
  const phone = findPhone(all);
  const hire = HIRE.test(all);
  const need = NEED.test(all);
  const product = PRODUCT.test(all);

  let status: LeadStatus = 'ACTIVE';
  if ((hire && (need || product)) || ((email || phone) && (need || product || hire))) status = 'HOT_LEAD';
  else if ((need && product) || hire) status = 'POTENTIAL_LEAD';

  const interests: string[] = [];
  const text = fold(all);
  if (/tienda|e-?commerce|shopify|vender en linea/.test(text)) interests.push('E-commerce');
  if (/landing/.test(text)) interests.push('Landing page');
  if (/\bapp\b|aplicacion movil|ios|android/.test(text)) interests.push('App móvil');
  if (/sistema|software|crm|erp|plataforma/.test(text)) interests.push('Software a medida');
  if (/marketing|seo|redes sociales|anuncios|google ads/.test(text)) interests.push('Marketing digital');
  if (/sitio|pagina|web/.test(text) && !interests.length) interests.push('Desarrollo web');

  const last = userMessages[userMessages.length - 1] ?? '';
  return {
    status,
    score: status === 'HOT_LEAD' ? 80 : status === 'POTENTIAL_LEAD' ? 55 : 20,
    summary: last ? `Último mensaje del visitante: "${last.slice(0, 160)}"` : 'Sin mensajes del visitante.',
    interests,
    email,
    phone,
    source: 'heuristic',
  };
}

/** Validates the model's JSON; returns null when it is unusable. */
export function parseLeadAnalysis(raw: string): LeadAnalysis | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  const status = String(data.status ?? '').toUpperCase();
  if (!(LEAD_STATUSES as readonly string[]).includes(status)) return null;
  const score = Math.max(0, Math.min(100, Math.round(Number(data.score) || 0)));
  const email = cleanString(data.email, 254);
  return {
    status: status as LeadStatus,
    score,
    summary: cleanString(data.summary, 400) ?? '',
    interests: parseList(data.interests)
      .map((item) => item.slice(0, 40))
      .slice(0, 5),
    name: cleanString(data.name, 120),
    email: email && isEmail(email) ? email.toLowerCase() : undefined,
    phone: cleanString(data.phone, 40),
    company: cleanString(data.company, 120),
    source: 'ai',
  };
}

/** New status after an analysis: only upwards, never over a human decision. */
export function escalate(current: string, analysed: LeadStatus): string {
  if (!(current in LEAD_RANK)) return current; // CONVERTED / CLOSED stay as set
  return LEAD_RANK[analysed] > LEAD_RANK[current] ? analysed : current;
}

// One analysis at a time per conversation, so two quick messages cannot both
// decide to send the same alert
const queue = new Map<string, Promise<void>>();

export function scheduleLeadAnalysis(conversationId: string): void {
  const previous = queue.get(conversationId) ?? Promise.resolve();
  const next: Promise<void> = previous
    .then(() => analyzeConversation(conversationId))
    .then(() => undefined)
    .catch((error) => console.error('[leads] Analysis failed:', error))
    .finally(() => {
      if (queue.get(conversationId) === next) queue.delete(conversationId);
    });
  queue.set(conversationId, next);
}

/** Waits for pending analyses (graceful shutdown, tests). */
export async function flushLeadAnalyses(): Promise<void> {
  await Promise.allSettled([...queue.values()]);
}

export async function analyzeConversation(conversationId: string): Promise<LeadAnalysis | null> {
  const conversation = await prisma.chatConversation.findUnique({
    where: { id: conversationId },
    include: { messages: { orderBy: { createdAt: 'desc' }, take: 30 } },
  });
  if (!conversation || !(conversation.status in LEAD_RANK)) return null;

  const messages = conversation.messages.reverse().filter((m) => m.role === 'user' || m.role === 'assistant');
  const userMessages = messages.filter((m) => m.role === 'user').map((m) => m.content);
  if (!userMessages.length) return null;

  const heuristic = heuristicLead(userMessages);
  let analysis: LeadAnalysis = heuristic;

  if (config.ai.leadAnalysis && isAIConfigured()) {
    const form = conversation.intakeAt
      ? `Formulario inicial (obligatorio para chatear): le interesa ${conversation.visitorInterest ?? 'sin indicar'}; dejó nombre y teléfono.\n\n`
      : '';
    const transcript = form + messages.map((m) => `${m.role === 'user' ? 'Visitante' : 'Asistente'}: ${m.content}`).join('\n');
    try {
      const result = await generate({
        systemInstruction: LEAD_INSTRUCTION,
        contents: `Conversación:\n${transcript}`,
        jsonSchema: LEAD_SCHEMA,
        temperature: 0,
        maxOutputTokens: 400,
        models: [config.ai.analysisModel, ...config.ai.fallbackModels],
      });
      const parsed = parseLeadAnalysis(result.text);
      if (parsed) {
        // Contact details the visitor typed are reliable even if the model missed them
        analysis = { ...parsed, email: parsed.email ?? heuristic.email, phone: parsed.phone ?? heuristic.phone };
      }
    } catch (error) {
      console.warn('[leads] AI analysis unavailable, using keywords:', error instanceof Error ? error.message : error);
    }
  }

  const status = escalate(conversation.status, analysis.status);
  const updated = await prisma.chatConversation.update({
    where: { id: conversation.id },
    data: {
      status,
      leadScore: analysis.score,
      leadSummary: analysis.summary || conversation.leadSummary,
      interests: analysis.interests.length ? JSON.stringify(analysis.interests) : conversation.interests,
      visitorName: conversation.visitorName ?? analysis.name,
      visitorEmail: conversation.visitorEmail ?? analysis.email,
      visitorPhone: conversation.visitorPhone ?? analysis.phone,
      visitorCompany: conversation.visitorCompany ?? analysis.company,
      analyzedAt: new Date(),
    },
  });

  // Alert once per level reached, from LEAD_ALERT_LEVEL up
  const notifiedRank = LEAD_RANK[updated.notifiedStatus ?? 'ACTIVE'] ?? 0;
  const alertRank = LEAD_RANK[config.ai.alertFrom];
  if (
    (updated.status === 'POTENTIAL_LEAD' || updated.status === 'HOT_LEAD') &&
    LEAD_RANK[updated.status] >= alertRank &&
    LEAD_RANK[updated.status] > notifiedRank
  ) {
    const sent = await sendLeadNotification({
      status: updated.status,
      conversationId: updated.id,
      visitorName: updated.visitorName,
      visitorEmail: updated.visitorEmail,
      visitorPhone: updated.visitorPhone,
      visitorCompany: updated.visitorCompany,
      visitorInterest: updated.visitorInterest,
      score: updated.leadScore,
      summary: updated.leadSummary,
      interests: parseList(updated.interests),
      lastMessage: userMessages[userMessages.length - 1],
      messageCount: userMessages.length,
    });
    if (sent) {
      await prisma.chatConversation.update({ where: { id: updated.id }, data: { notifiedStatus: updated.status } });
    }
  }

  return analysis;
}
