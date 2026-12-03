import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { config } from '../config';
import { CONVERSATION_STATUSES, LEAD_RANK, normalizeStatus } from '../constants/statuses';
import { prisma } from '../lib/prisma';
import { ChatInputError, fallbackReply, finishChat, prepareChat, SESSION_ID_RE } from '../services/ai/chat';
import type { PreparedChat } from '../services/ai/chat';
import { AIUnavailableError, aiStatus, generate, streamText } from '../services/ai/gemini';
import { parseIntake, saveIntake } from '../services/ai/intake';
import type { GenerateResult } from '../services/ai/gemini';
import { findProjects, getKnowledge, projectCard } from '../services/ai/knowledge';
import { cleanString, parseList } from '../utils/text';

const meta = (req: Request) => ({
  ip: req.ip,
  userAgent: req.headers['user-agent'],
  referer: req.headers.referer,
});

function inputError(res: Response, error: unknown): boolean {
  if (error instanceof ChatInputError) {
    res.status(error.status).json({ success: false, message: error.message });
    return true;
  }
  return false;
}

// ============================================
// CHAT FORM: name, phone and interest before the first message
// ============================================
export const chatIntake = async (req: Request, res: Response) => {
  try {
    const intake = parseIntake(req.body);
    await saveIntake(intake, meta(req));
    return res.json({ success: true, data: { sessionId: intake.sessionId, name: intake.name, interest: intake.interest } });
  } catch (error) {
    if (inputError(res, error)) return;
    console.error('Chat intake error:', error);
    return res.status(500).json({ success: false, message: 'No se pudieron guardar tus datos. Intenta de nuevo.' });
  }
};

// ============================================
// CHAT (JSON): one complete answer
// ============================================
export const chatWithAI = async (req: Request, res: Response) => {
  let prepared: PreparedChat;
  try {
    prepared = await prepareChat(req.body, meta(req));
  } catch (error) {
    if (inputError(res, error)) return;
    console.error('AI Chat error:', error);
    return res.status(500).json({ success: false, message: 'Error al procesar el mensaje' });
  }

  try {
    let reply = prepared.cannedReply ?? '';
    let generated: GenerateResult | null = null;
    if (!reply) {
      try {
        generated = await generate({ systemInstruction: prepared.systemInstruction, contents: prepared.contents });
        reply = generated.text;
      } catch (error) {
        if (!(error instanceof AIUnavailableError)) throw error;
        reply = fallbackReply(prepared.message, prepared.knowledge);
      }
    }
    const result = await finishChat(prepared, reply, generated);
    return res.json({ success: true, data: result });
  } catch (error) {
    console.error('AI Chat error:', error);
    return res.status(500).json({ success: false, message: 'Error al procesar el mensaje' });
  }
};

// ============================================
// CHAT (stream): Server-Sent Events
//   event: start  data: {"sessionId"}
//   event: delta  data: {"text"}            (repeated)
//   event: done   data: {ChatResult}
//   event: error  data: {"message"}
// ============================================
export const chatStream = async (req: Request, res: Response) => {
  let prepared: PreparedChat;
  try {
    prepared = await prepareChat(req.body, meta(req));
  } catch (error) {
    if (inputError(res, error)) return;
    console.error('AI Chat stream error:', error);
    return res.status(500).json({ success: false, message: 'Error al procesar el mensaje' });
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  // The visitor may close the chat mid-answer: the reply is still generated
  // and saved (it shows up in their history), we just stop writing.
  let open = true;
  req.on('close', () => {
    open = false;
  });
  const send = (event: string, data: unknown) => {
    if (!open || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  send('start', { sessionId: prepared.sessionId });

  try {
    let reply = prepared.cannedReply ?? '';
    let generated: GenerateResult | null = null;
    if (reply) {
      send('delta', { text: reply });
    } else {
      try {
        generated = await streamText({ systemInstruction: prepared.systemInstruction, contents: prepared.contents }, (text) =>
          send('delta', { text }),
        );
        reply = generated.text;
      } catch (error) {
        if (!(error instanceof AIUnavailableError)) throw error;
        const partial = (error as AIUnavailableError & { partial?: string }).partial;
        if (partial) {
          // The model stopped mid-answer: keep what was said and close politely
          const ending = `\n\n(Se interrumpió la respuesta. Si quieres, escríbenos por WhatsApp al ${config.company.whatsapp}.)`;
          send('delta', { text: ending });
          reply = partial + ending;
        } else {
          reply = fallbackReply(prepared.message, prepared.knowledge);
          send('delta', { text: reply });
        }
      }
    }
    const result = await finishChat(prepared, reply, generated);
    send('done', result);
  } catch (error) {
    console.error('AI Chat stream error:', error);
    send('error', { message: 'Error al procesar el mensaje' });
  } finally {
    if (!res.writableEnded) res.end();
  }
};

// ============================================
// HISTORY (public, by the visitor's own session id)
// ============================================
export const getConversationHistory = async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    if (!SESSION_ID_RE.test(sessionId)) {
      return res.json({ success: true, data: { messages: [] } });
    }

    const conversation = await prisma.chatConversation.findUnique({
      where: { sessionId },
      include: {
        messages: {
          where: { role: { in: ['user', 'assistant'] } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    });

    if (!conversation) {
      return res.json({ success: true, data: { messages: [] } });
    }

    const knowledge = await getKnowledge();
    const cards = new Map(knowledge.projects.map((p) => [p.slug, projectCard(p)]));
    return res.json({
      success: true,
      data: {
        sessionId: conversation.sessionId,
        messages: conversation.messages.reverse().map((m) => ({
          role: m.role,
          content: m.content,
          timestamp: m.createdAt,
          projects: m.projects
            ? parseList(m.projects)
                .map((slug) => cards.get(slug) ?? slug)
                .filter(Boolean)
            : undefined,
        })),
      },
    });
  } catch (error) {
    console.error('Get history error:', error);
    return res.status(500).json({ success: false, message: 'Error al obtener historial' });
  }
};

// ============================================
// PROJECT SEARCH (public; keyword search, no AI call)
// ============================================
export const searchProjects = async (req: Request, res: Response) => {
  try {
    const query = cleanString(req.body?.query, 200);
    if (!query) {
      return res.status(400).json({ success: false, message: 'Query inválido' });
    }
    const knowledge = await getKnowledge();
    const projects = findProjects(query, knowledge.projects, 6).map(projectCard);
    return res.json({
      success: true,
      data: {
        projects,
        message: projects.length > 0 ? undefined : 'No se encontraron proyectos con esos términos.',
      },
    });
  } catch (error) {
    console.error('Search error:', error);
    return res.status(500).json({ success: false, message: 'Error al buscar proyectos' });
  }
};

// ============================================
// ADMIN: conversations
// ============================================
const conversationFields = (c: {
  id: string;
  sessionId: string;
  visitorName: string | null;
  visitorEmail: string | null;
  visitorPhone: string | null;
  visitorCompany: string | null;
  visitorInterest: string | null;
  intakeAt: Date | null;
  status: string;
  notes: string | null;
  leadScore: number | null;
  leadSummary: string | null;
  interests: string | null;
  source: string | null;
  lastMessageAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) => ({
  id: c.id,
  sessionId: c.sessionId,
  visitorName: c.visitorName,
  visitorEmail: c.visitorEmail,
  visitorPhone: c.visitorPhone,
  visitorCompany: c.visitorCompany,
  visitorInterest: c.visitorInterest,
  intakeAt: c.intakeAt,
  status: c.status,
  notes: c.notes,
  leadScore: c.leadScore,
  leadSummary: c.leadSummary,
  interests: parseList(c.interests),
  source: c.source,
  lastMessageAt: c.lastMessageAt,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

export const listConversations = async (req: Request, res: Response) => {
  try {
    // Optional ?status=, ?limit= (default 50, max 200) and ?page=
    const status = req.query.status ? normalizeStatus(req.query.status, CONVERSATION_STATUSES) : undefined;
    const take = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? '50'), 10) || 50, 1), 200);
    const page = Math.max(Number.parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const where = status ? { status } : {};

    const [total, conversations] = await Promise.all([
      prisma.chatConversation.count({ where }),
      prisma.chatConversation.findMany({
        where,
        include: {
          messages: {
            where: { role: 'user' },
            take: 1,
            orderBy: { createdAt: 'desc' },
          },
          _count: { select: { messages: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take,
        skip: (page - 1) * take,
      }),
    ]);

    return res.json({
      success: true,
      data: conversations.map((c) => ({
        ...conversationFields(c),
        messageCount: c._count.messages,
        lastMessage: c.messages[0]?.content?.substring(0, 140),
      })),
      pagination: {
        total,
        page,
        pages: Math.ceil(total / take),
      },
    });
  } catch (error) {
    console.error('List conversations error:', error);
    return res.status(500).json({ success: false, message: 'Error al listar conversaciones' });
  }
};

export const getConversationById = async (req: Request, res: Response) => {
  try {
    const conversation = await prisma.chatConversation.findUnique({
      where: { id: req.params.id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });

    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversación no encontrada' });
    }

    return res.json({
      success: true,
      data: {
        ...conversationFields(conversation),
        messages: conversation.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          projects: m.projects ? parseList(m.projects) : undefined,
          model: m.model,
          latencyMs: m.latencyMs,
          createdAt: m.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error('Get conversation error:', error);
    return res.status(500).json({ success: false, message: 'Error al obtener conversación' });
  }
};

export const updateConversationStatus = async (req: Request, res: Response) => {
  try {
    const data: Prisma.ChatConversationUpdateInput = {};
    if (req.body?.status !== undefined) {
      const status = normalizeStatus(req.body.status, CONVERSATION_STATUSES);
      if (!status) {
        return res.status(400).json({ success: false, message: 'Estado inválido' });
      }
      data.status = status;
      // A lead marked by a person needs no email alert afterwards
      if (status in LEAD_RANK && status !== 'ACTIVE') data.notifiedStatus = status;
    }
    if (req.body?.notes !== undefined) {
      data.notes = req.body.notes === null ? null : (cleanString(req.body.notes, 5000) ?? null);
    }

    const conversation = await prisma.chatConversation.update({ where: { id: req.params.id }, data });
    return res.json({ success: true, data: conversationFields(conversation) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Conversación no encontrada' });
    }
    console.error('Update conversation error:', error);
    return res.status(500).json({ success: false, message: 'Error al actualizar conversación' });
  }
};

export const deleteConversation = async (req: Request, res: Response) => {
  try {
    // Messages are removed with it (onDelete: Cascade)
    await prisma.chatConversation.delete({ where: { id: req.params.id } });
    return res.json({ success: true, message: 'Conversación eliminada exitosamente' });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Conversación no encontrada' });
    }
    console.error('Delete conversation error:', error);
    return res.status(500).json({ success: false, message: 'Error al eliminar conversación' });
  }
};

// ============================================
// ADMIN: assistant status and usage
// ============================================
export const getAIStatus = async (_req: Request, res: Response) => {
  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [replies, fallbacks, usage, conversations] = await Promise.all([
      prisma.chatMessage.count({ where: { role: 'assistant', createdAt: { gte: since } } }),
      prisma.chatMessage.count({ where: { role: 'assistant', createdAt: { gte: since }, model: 'fallback' } }),
      prisma.chatMessage.aggregate({
        where: { role: 'assistant', createdAt: { gte: since }, NOT: { model: 'fallback' } },
        _avg: { latencyMs: true },
        _sum: { tokensIn: true, tokensOut: true },
      }),
      prisma.chatConversation.count({ where: { createdAt: { gte: since } } }),
    ]);

    return res.json({
      success: true,
      data: {
        ...aiStatus,
        leadAnalysis: config.ai.leadAnalysis,
        last7Days: {
          conversations,
          replies,
          fallbackReplies: fallbacks,
          avgLatencyMs: usage._avg.latencyMs ? Math.round(usage._avg.latencyMs) : null,
          tokensIn: usage._sum.tokensIn ?? 0,
          tokensOut: usage._sum.tokensOut ?? 0,
        },
      },
    });
  } catch (error) {
    console.error('AI status error:', error);
    return res.status(500).json({ success: false, message: 'Error al obtener el estado del asistente' });
  }
};
