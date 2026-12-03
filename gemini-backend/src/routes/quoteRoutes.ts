import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { config } from '../config';
import { QUOTE_STATUSES, normalizeStatus } from '../constants/statuses';
import { prisma } from '../lib/prisma';
import { authenticate, authorize } from '../middleware/auth';
import { formLimiter } from '../middleware/rateLimits';
import { actions, button, card, chips, formatDateTime, layout, mailto, note, quote, rows, stats, tel } from '../services/emailTemplates';
import { sendMail } from '../services/mailer';
import { cleanString, escapeHtml, isEmail, parseList, whatsappNumber } from '../utils/text';

const router = Router();

const notFound = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';

// Yes/no form answers arrive as 'Sí'/'No' strings (or booleans from other clients)
const isYes = (value: unknown): boolean => {
  if (value === true) return true;
  if (typeof value !== 'string') return false;
  return ['sí', 'si', 'true'].includes(value.trim().toLowerCase());
};

/** Free-text answers of the questionnaire and their maximum length. */
const TEXT_FIELDS = {
  companyName: 200,
  businessType: 200,
  websiteGoal: 300,
  platform: 200,
  platformReason: 1000,
  hasDesign: 300,
  inspirationUrls: 2000,
  pageCount: 50,
  customPages: 2000,
  customFeatures: 2000,
  productCount: 50,
  contentProvider: 300,
  supportPeriod: 200,
  launchDate: 100,
  budget: 100,
  additionalInfo: 5000,
  contactEmail: 254,
  contactPhone: 40,
} as const;
type TextField = keyof typeof TEXT_FIELDS;

/** Multiple-choice answers, stored as JSON arrays. */
const LIST_FIELDS = ['visualIdentity', 'pages', 'features', 'storeFeatures'] as const;
type ListField = (typeof LIST_FIELDS)[number];

const badRequest = (res: Response, message: string) => res.status(400).json({ success: false, message, error: message });

// POST /api/quotes - Crear nueva solicitud de cotización
router.post('/', formLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = {} as Record<TextField, string | undefined>;
    for (const [key, max] of Object.entries(TEXT_FIELDS) as Array<[TextField, number]>) {
      text[key] = cleanString(body[key], max);
    }
    const lists = {} as Record<ListField, string[]>;
    for (const key of LIST_FIELDS) {
      lists[key] = parseList(body[key])
        .map((item) => item.slice(0, 200))
        .slice(0, 40);
    }

    if (!text.companyName || !text.businessType) {
      badRequest(res, 'El nombre de la empresa y el giro del negocio son obligatorios');
      return;
    }
    if (text.contactEmail && !isEmail(text.contactEmail)) {
      badRequest(res, 'El correo electrónico no es válido');
      return;
    }

    const asJson = (items: string[]) => (items.length ? JSON.stringify(items) : null);
    const quoteRequest = await prisma.quoteRequest.create({
      data: {
        companyName: text.companyName,
        businessType: text.businessType,
        websiteGoal: text.websiteGoal,
        platform: text.platform,
        platformReason: text.platformReason,
        hasDesign: text.hasDesign,
        visualIdentity: asJson(lists.visualIdentity),
        inspirationUrls: text.inspirationUrls,
        pageCount: text.pageCount,
        pages: asJson(lists.pages),
        customPages: text.customPages,
        features: asJson(lists.features),
        customFeatures: text.customFeatures,
        hasStore: isYes(body.hasStore),
        productCount: text.productCount,
        storeFeatures: asJson(lists.storeFeatures),
        contentProvider: text.contentProvider,
        needsTraining: isYes(body.needsTraining),
        supportPeriod: text.supportPeriod,
        launchDate: text.launchDate,
        budget: text.budget,
        additionalInfo: text.additionalInfo,
        contactEmail: text.contactEmail?.toLowerCase(),
        contactPhone: text.contactPhone,
        ip: req.ip,
        userAgent: cleanString(req.headers['user-agent'], 300),
        source: 'website-form',
      },
    });

    // Answer first: the request is saved, the email can take its time
    res.status(201).json({
      success: true,
      message: 'Quote request submitted successfully',
      id: quoteRequest.id,
    });

    void sendMail({
      to: config.email.recipients.forms,
      replyTo: text.contactEmail,
      subject: `💼 Nueva cotización - ${text.companyName}`,
      html: renderQuoteEmail(text, lists, {
        id: quoteRequest.id,
        hasStore: isYes(body.hasStore),
        needsTraining: isYes(body.needsTraining),
      }),
    });
  } catch (error) {
    console.error('Error creating quote request:', error);
    res.status(500).json({ success: false, message: 'No se pudo enviar la solicitud', error: 'Failed to submit quote request' });
  }
});

/** The team's email for a new quote request. The helpers escape every answer. */
function renderQuoteEmail(
  text: Record<TextField, string | undefined>,
  lists: Record<ListField, string[]>,
  request: { id: string; hasStore: boolean; needsTraining: boolean },
): string {
  const company = text.companyName ?? '';
  const adminLink = `${config.adminUrl}#cotizaciones/${encodeURIComponent(request.id)}`;
  const tags = (items: string[]) => (items.length ? chips(items) : null);
  // A card only when it has something to show
  const section = (title: string, html: string) => (html ? card(title, html) : '');

  const hero = [
    stats([
      { label: 'Presupuesto', value: text.budget || 'Sin definir' },
      { label: 'Lanzamiento', value: text.launchDate || 'Sin fecha' },
      { label: 'Plataforma', value: text.platform || 'Sin preferencia' },
    ]),
    actions(
      text.contactEmail ? button(`mailto:${text.contactEmail}`, 'Responder por correo') : '',
      text.contactPhone ? button(`https://wa.me/${whatsappNumber(text.contactPhone)}`, 'WhatsApp', 'whatsapp') : '',
      button(adminLink, 'Ver en el panel', 'ghost'),
    ),
  ].join('');

  const body = [
    section(
      'Contacto',
      rows([
        ['Empresa', company],
        ['Giro', text.businessType],
        ['Correo', text.contactEmail ? mailto(text.contactEmail) : null, true],
        ['Teléfono', text.contactPhone ? tel(text.contactPhone) : null, true],
      ]),
    ),
    section(
      'Proyecto',
      rows([
        ['Objetivo', text.websiteGoal],
        ['Plataforma', text.platform],
        ['Por qué', text.platformReason],
        ['Páginas', text.pageCount],
        ['Secciones', tags(lists.pages), true],
        ['Otras secciones', text.customPages],
        ['Funciones', tags(lists.features), true],
        ['Otras funciones', text.customFeatures],
      ]),
    ),
    section(
      'Diseño',
      rows([
        ['¿Tiene diseño?', text.hasDesign || 'No especificado'],
        ['Identidad visual', tags(lists.visualIdentity), true],
        ['Referencias', text.inspirationUrls],
      ]),
    ),
    request.hasStore
      ? section(
          'Tienda en línea',
          rows([
            ['Productos', text.productCount || 'Sin especificar'],
            ['Funciones', tags(lists.storeFeatures), true],
          ]),
        )
      : '',
    section(
      'Contenido y soporte',
      rows([
        ['Contenido', text.contentProvider],
        ['Capacitación', request.needsTraining ? 'Sí la necesita' : 'No'],
        ['Soporte', text.supportPeriod],
      ]),
    ),
    text.additionalInfo ? card('Información adicional', quote(text.additionalInfo)) : '',
    note(`Solicitud ${escapeHtml(request.id)} · Recibida el ${escapeHtml(formatDateTime())}`),
  ].join('');

  return layout({
    preheader: [text.businessType, text.websiteGoal, text.budget && `Presupuesto: ${text.budget}`].filter(Boolean).join(' · '),
    eyebrow: 'Solicitud de cotización',
    title: ['Nueva cotización de ', { accent: company }],
    lead: text.businessType,
    hero,
    body,
    audience: 'team',
  });
}

// GET /api/quotes - Obtener todas las solicitudes (requiere auth)
router.get('/', authenticate, authorize('ADMIN', 'EDITOR'), async (req: Request, res: Response): Promise<void> => {
  try {
    const status = req.query.status ? normalizeStatus(req.query.status, QUOTE_STATUSES) : undefined;
    const take = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? '20'), 10) || 20, 1), 100);
    const page = Math.max(Number.parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const where = status ? { status } : {};

    const [quotes, total] = await Promise.all([
      prisma.quoteRequest.findMany({
        where,
        include: {
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * take,
        take,
      }),
      prisma.quoteRequest.count({ where }),
    ]);

    res.json({
      success: true,
      data: quotes,
      pagination: {
        page,
        limit: take,
        total,
        pages: Math.ceil(total / take),
      },
    });
  } catch (error) {
    console.error('Error fetching quotes:', error);
    res.status(500).json({ success: false, message: 'Error al obtener las cotizaciones', error: 'Failed to fetch quotes' });
  }
});

// GET /api/quotes/:id - Obtener una solicitud específica
router.get('/:id', authenticate, authorize('ADMIN', 'EDITOR'), async (req: Request, res: Response): Promise<void> => {
  try {
    const quote = await prisma.quoteRequest.findUnique({
      where: { id: req.params.id },
      include: {
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!quote) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada', error: 'Quote request not found' });
      return;
    }

    res.json({ success: true, data: quote });
  } catch (error) {
    console.error('Error fetching quote:', error);
    res.status(500).json({ success: false, message: 'Error al obtener la cotización', error: 'Failed to fetch quote' });
  }
});

// PATCH /api/quotes/:id - Actualizar estado, monto y notas
router.patch('/:id', authenticate, authorize('ADMIN', 'EDITOR'), async (req: Request, res: Response): Promise<void> => {
  try {
    const data: Prisma.QuoteRequestUncheckedUpdateInput = {};
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (body.status !== undefined) {
      const status = normalizeStatus(body.status, QUOTE_STATUSES);
      if (!status) {
        badRequest(res, 'Estado inválido');
        return;
      }
      data.status = status;
    }
    if (body.notes !== undefined) {
      data.notes = body.notes === null ? null : (cleanString(body.notes, 5000) ?? null);
    }
    if (body.quotedAmount !== undefined) {
      if (body.quotedAmount === null || body.quotedAmount === '') {
        data.quotedAmount = null;
      } else {
        const amount = Number(body.quotedAmount);
        if (!Number.isFinite(amount) || amount < 0 || amount > 1e10) {
          badRequest(res, 'Monto inválido');
          return;
        }
        data.quotedAmount = new Prisma.Decimal(amount.toFixed(2));
      }
    }
    if (body.assignedToId !== undefined) {
      data.assignedToId = typeof body.assignedToId === 'string' ? body.assignedToId : null;
    }

    const quote = await prisma.quoteRequest.update({
      where: { id: req.params.id },
      data,
      include: {
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    res.json({ success: true, data: quote });
  } catch (error) {
    if (notFound(error)) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada', error: 'Quote request not found' });
      return;
    }
    console.error('Error updating quote:', error);
    res.status(500).json({ success: false, message: 'Error al actualizar la cotización', error: 'Failed to update quote' });
  }
});

// DELETE /api/quotes/:id - Eliminar solicitud
router.delete('/:id', authenticate, authorize('ADMIN', 'EDITOR'), async (req: Request, res: Response): Promise<void> => {
  try {
    await prisma.quoteRequest.delete({ where: { id: req.params.id } });
    res.json({ success: true, message: 'Quote request deleted' });
  } catch (error) {
    if (notFound(error)) {
      res.status(404).json({ success: false, message: 'Cotización no encontrada', error: 'Quote request not found' });
      return;
    }
    console.error('Error deleting quote:', error);
    res.status(500).json({ success: false, message: 'Error al eliminar la cotización', error: 'Failed to delete quote' });
  }
});

export default router;
