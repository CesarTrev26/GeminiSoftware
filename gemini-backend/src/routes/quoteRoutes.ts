import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { config } from '../config';
import { QUOTE_STATUSES, normalizeStatus } from '../constants/statuses';
import { prisma } from '../lib/prisma';
import { authenticate, authorize } from '../middleware/auth';
import { formLimiter } from '../middleware/rateLimits';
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

// Used by the email template below
const safeJsonParse = (value: unknown): string[] => parseList(value);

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

    // Every value that reaches the HTML is escaped here, once
    const escaped = {} as Record<TextField, string | undefined>;
    for (const key of Object.keys(TEXT_FIELDS) as TextField[]) {
      escaped[key] = text[key] === undefined ? undefined : escapeHtml(text[key]);
    }
    const escapedLists = {} as Record<ListField, string[] | undefined>;
    for (const key of LIST_FIELDS) {
      escapedLists[key] = lists[key].length ? lists[key].map(escapeHtml) : undefined;
    }

    void sendMail({
      to: config.email.recipients.forms,
      replyTo: text.contactEmail,
      subject: `💼 Nueva cotización - ${text.companyName}`,
      html: renderQuoteEmail(
        {
          ...escaped,
          ...escapedLists,
          companyName: escapeHtml(text.companyName),
          businessType: escapeHtml(text.businessType),
          hasStore: isYes(body.hasStore),
          needsTraining: isYes(body.needsTraining),
        },
        quoteRequest,
      ),
    });
  } catch (error) {
    console.error('Error creating quote request:', error);
    res.status(500).json({ success: false, message: 'No se pudo enviar la solicitud', error: 'Failed to submit quote request' });
  }
});

/** Questionnaire answers, already HTML-escaped. */
type QuoteEmailFields = {
  [K in Exclude<TextField, 'companyName' | 'businessType'>]?: string;
} & {
  companyName: string;
  businessType: string;
  visualIdentity?: string[];
  pages?: string[];
  features?: string[];
  storeFeatures?: string[];
  hasStore: boolean;
  needsTraining: boolean;
};

function renderQuoteEmail(fields: QuoteEmailFields, quoteRequest: { id: string }): string {
  const {
    companyName,
    businessType,
    websiteGoal,
    platform,
    platformReason,
    hasDesign,
    visualIdentity,
    inspirationUrls,
    pageCount,
    pages,
    customPages,
    features,
    customFeatures,
    hasStore,
    productCount,
    storeFeatures,
    contentProvider,
    needsTraining,
    supportPeriod,
    launchDate,
    budget,
    additionalInfo,
    contactEmail,
    contactPhone,
  } = fields;
  const adminLink = `${config.adminUrl}#cotizaciones/${encodeURIComponent(quoteRequest.id)}`;

  return `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <meta name="color-scheme" content="light only">
          <meta name="supported-color-schemes" content="light">
          <style>
            body { margin: 0; padding: 0; }
            table { border-spacing: 0; border-collapse: collapse; }
            img { border: 0; line-height: 100%; outline: none; text-decoration: none; }
            [data-ogsc] { background-color: #ffffff !important; }
            [data-ogsc] * { color: inherit !important; }
            @media (prefers-color-scheme: dark) {
              .email-body, .email-body * { background-color: #f0f4f8 !important; }
              .email-container, .email-container * { background-color: #ffffff !important; }
              .email-text { color: #333333 !important; }
              .email-heading { color: #01183D !important; }
            }
          </style>
        </head>
        <body class="email-body" bgcolor="#f0f4f8" style="margin: 0; padding: 0; background-color: #f0f4f8 !important; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f0f4f8">
            <tr>
              <td align="center" bgcolor="#f0f4f8" style="padding: 20px 10px; background-color: #f0f4f8 !important;">
                <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-container" bgcolor="#ffffff" style="max-width: 600px; background-color: #ffffff !important; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,55,153,0.08);">
                  
                  <!-- Header -->
                  <tr>
                    <td style="background: linear-gradient(135deg, #01183D 0%, #003799 50%, #00D3FF 100%); padding: 35px 20px; text-align: center;">
                      <h1 style="color: white !important; margin: 0 0 8px; font-size: 26px; font-weight: 600; line-height: 1.2;">💼 Nueva Cotización</h1>
                      <p style="color: rgba(255,255,255,0.9) !important; margin: 0; font-size: 14px; line-height: 1.4;">Solicitud desde el formulario web</p>
                    </td>
                  </tr>
                  
                  <!-- Content -->
                  <tr>
                    <td style="padding: 30px 25px;">
                      
                      <!-- Company Info -->
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background: linear-gradient(135deg, #f8f9ff 0%, #e8f4ff 100%); background-color: #f8f9ff !important; border-radius: 10px; margin-bottom: 18px; border-left: 4px solid #00D3FF;">
                        <tr>
                          <td style="padding: 22px 20px; background-color: transparent !important;">
                            <h2 style="color: #01183D !important; margin: 0 0 16px; font-size: 18px; font-weight: 600; line-height: 1.3;">🏢 Información de la Empresa</h2>
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                              <tr>
                                <td style="padding-bottom: 12px;">
                                  <div style="color: #666 !important; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; line-height: 1.4;">Empresa</div>
                                  <div style="color: #01183D !important; font-size: 17px; font-weight: 600; line-height: 1.4;">${companyName}</div>
                                </td>
                              </tr>
                              <tr>
                                <td style="padding-bottom: 12px;">
                                  <div style="color: #666 !important; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; line-height: 1.4;">Giro del Negocio</div>
                                  <div style="color: #01183D !important; font-size: 15px; font-weight: 500; line-height: 1.5;">${businessType}</div>
                                </td>
                              </tr>
                              ${websiteGoal ? `
                              <tr>
                                <td>
                                  <div style="color: #666 !important; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; line-height: 1.4;">Objetivo del Sitio</div>
                                  <div style="color: #333 !important; font-size: 14px; line-height: 1.5;">${websiteGoal}</div>
                                </td>
                              </tr>
                              ` : ''}
                            </table>
                          </td>
                        </tr>
                      </table>
                      
                      <!-- Contact Info -->
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color: #ffffff !important; border: 2px solid #e8f4ff; border-radius: 10px; margin-bottom: 18px;">
                        <tr>
                          <td bgcolor="#ffffff" style="padding: 18px 20px; background-color: #ffffff !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">📞 Información de Contacto</h3>
                            ${contactEmail ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;">📧 <a href="mailto:${contactEmail}" style="color: #003799 !important; text-decoration: none; font-weight: 500;">${contactEmail}</a></p>` : ''}
                            ${contactPhone ? `<p class="email-text" style="margin: 0; line-height: 1.6; color: #333333 !important; font-size: 14px;">📱 <a href="tel:${contactPhone}" style="color: #003799 !important; text-decoration: none; font-weight: 500;">${contactPhone}</a></p>` : ''}
                          </td>
                        </tr>
                      </table>
                      
                      <!-- Platform -->
                      ${platform ? `
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color: #ffffff !important; border: 2px solid #e8f4ff; border-radius: 10px; margin-bottom: 18px;">
                        <tr>
                          <td bgcolor="#ffffff" style="padding: 18px 20px; background-color: #ffffff !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">🖥️ Plataforma</h3>
                            <p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Preferencia:</strong> <span bgcolor="#00D3FF" style="display: inline-block; background-color: #00D3FF !important; color: #01183D !important; padding: 4px 12px; border-radius: 15px; font-size: 13px; font-weight: 600; line-height: 1.4;">${platform}</span></p>
                            ${platformReason ? `<p class="email-text" style="margin: 0; line-height: 1.6; color: #555555 !important; font-size: 14px;">Razón: ${platformReason}</p>` : ''}
                          </td>
                        </tr>
                      </table>
                      ` : ''}
                      
                      <!-- Design -->
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color: #ffffff !important; border: 2px solid #e8f4ff; border-radius: 10px; margin-bottom: 18px;">
                        <tr>
                          <td bgcolor="#ffffff" style="padding: 18px 20px; background-color: #ffffff !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">🎨 Diseño</h3>
                            <p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">¿Tiene diseño?</strong> ${hasDesign || 'No especificado'}</p>
                            ${visualIdentity ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Identidad Visual:</strong> ${safeJsonParse(visualIdentity).join(', ')}</p>` : ''}
                            ${inspirationUrls ? `<p class="email-text" style="margin: 0; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Referencias:</strong> ${inspirationUrls}</p>` : ''}
                          </td>
                        </tr>
                      </table>
                      
                      <!-- Content & Pages -->
                      ${(pageCount || pages || customPages || features || customFeatures) ? `
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color: #ffffff !important; border: 2px solid #e8f4ff; border-radius: 10px; margin-bottom: 18px;">
                        <tr>
                          <td bgcolor="#ffffff" style="padding: 18px 20px; background-color: #ffffff !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">📄 Contenido del Sitio</h3>
                            ${pageCount ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Cantidad de páginas:</strong> ${pageCount}</p>` : ''}
                            ${pages ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Páginas solicitadas:</strong><br>${safeJsonParse(pages).map((p: string) => `<span bgcolor="#f0f4f8" style="display: inline-block; background-color: #f0f4f8 !important; color: #333333 !important; padding: 4px 10px; border-radius: 12px; margin: 3px 3px 3px 0; font-size: 13px; line-height: 1.4;">${p}</span>`).join('')}</p>` : ''}
                            ${customPages ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Páginas personalizadas:</strong><br><span bgcolor="#fffbeb" style="display: block; background-color: #fffbeb !important; color: #92400e !important; padding: 10px; border-radius: 8px; margin-top: 6px; font-size: 13px; border-left: 3px solid #f59e0b;">${customPages}</span></p>` : ''}
                            ${features ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Funcionalidades:</strong><br>${safeJsonParse(features).map((f: string) => `<span bgcolor="#e8f4ff" style="display: inline-block; background-color: #e8f4ff !important; color: #01183D !important; padding: 4px 10px; border-radius: 12px; margin: 3px 3px 3px 0; font-size: 13px; line-height: 1.4;">✓ ${f}</span>`).join('')}</p>` : ''}
                            ${customFeatures ? `<p class="email-text" style="margin: 0; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Funcionalidades personalizadas:</strong><br><span bgcolor="#fffbeb" style="display: block; background-color: #fffbeb !important; color: #92400e !important; padding: 10px; border-radius: 8px; margin-top: 6px; font-size: 13px; border-left: 3px solid #f59e0b;">${customFeatures}</span></p>` : ''}
                          </td>
                        </tr>
                      </table>
                      ` : ''}
                      
                      <!-- Store -->
                      ${isYes(hasStore) ? `
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff5e6" style="background: linear-gradient(135deg, #fff5e6 0%, #ffe8cc 100%); background-color: #fff5e6 !important; border-radius: 10px; margin-bottom: 18px; border-left: 4px solid #F59E0B;">
                        <tr>
                          <td bgcolor="#fff5e6" style="padding: 18px 20px; background-color: #fff5e6 !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">🛒 Tienda en Línea</h3>
                            ${productCount ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Cantidad de productos:</strong> ${productCount}</p>` : ''}
                            ${storeFeatures ? `<p class="email-text" style="margin: 0; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Características de la tienda:</strong><br>${safeJsonParse(storeFeatures).map((f: string) => `<span bgcolor="#ffffff" style="display: inline-block; background-color: #ffffff !important; color: #333333 !important; padding: 4px 10px; border-radius: 12px; margin: 3px 3px 3px 0; font-size: 13px; line-height: 1.4;">🛍️ ${f}</span>`).join('')}</p>` : ''}
                          </td>
                        </tr>
                      </table>
                      ` : ''}
                      
                      <!-- Support & Training -->
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color: #ffffff !important; border: 2px solid #e8f4ff; border-radius: 10px; margin-bottom: 18px;">
                        <tr>
                          <td bgcolor="#ffffff" style="padding: 18px 20px; background-color: #ffffff !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">🎓 Soporte y Capacitación</h3>
                            ${contentProvider ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Proveedor de contenido:</strong> ${contentProvider}</p>` : ''}
                            ${isYes(needsTraining) ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;">✅ Requiere capacitación</p>` : ''}
                            ${supportPeriod ? `<p class="email-text" style="margin: 0; line-height: 1.6; color: #333333 !important; font-size: 14px;"><strong style="color: #01183D !important;">Periodo de soporte:</strong> ${supportPeriod}</p>` : ''}
                          </td>
                        </tr>
                      </table>
                      
                      <!-- Timeline -->
                      ${launchDate || budget ? `
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e6f7ff" style="background: linear-gradient(135deg, #e6f7ff 0%, #cceeff 100%); background-color: #e6f7ff !important; border-radius: 10px; margin-bottom: 18px; border-left: 4px solid #003799;">
                        <tr>
                          <td bgcolor="#e6f7ff" style="padding: 18px 20px; background-color: #e6f7ff !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">⏰ Tiempos y presupuesto</h3>
                            ${launchDate ? `<p class="email-text" style="margin: 0 0 8px; line-height: 1.6; color: #333333 !important; font-size: 14px;">📅 <strong style="color: #01183D !important;">Fecha de lanzamiento deseada:</strong> ${launchDate}</p>` : ''}
                            ${budget ? `<p class="email-text" style="margin: 0; line-height: 1.6; color: #333333 !important; font-size: 14px;">💰 <strong style="color: #01183D !important;">Presupuesto estimado:</strong> ${budget}</p>` : ''}
                          </td>
                        </tr>
                      </table>
                      ` : ''}
                      
                      <!-- Additional Info -->
                      ${additionalInfo ? `
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color: #ffffff !important; border: 2px solid #e8f4ff; border-radius: 10px; margin-bottom: 18px;">
                        <tr>
                          <td bgcolor="#ffffff" style="padding: 18px 20px; background-color: #ffffff !important;">
                            <h3 class="email-heading" style="color: #01183D !important; margin: 0 0 12px; font-size: 15px; font-weight: 600; line-height: 1.3;">💬 Información Adicional</h3>
                            <p class="email-text" style="color: #333333 !important; line-height: 1.6; margin: 0; font-size: 14px;">${additionalInfo}</p>
                          </td>
                        </tr>
                      </table>
                      ` : ''}
                      
                      <!-- Request ID & Timestamp -->
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8f9ff" style="background: linear-gradient(135deg, #f8f9ff 0%, #e8f4ff 100%); background-color: #f8f9ff !important; border-radius: 10px; margin-bottom: 22px; border-left: 4px solid #00D3FF;">
                        <tr>
                          <td bgcolor="#f8f9ff" style="padding: 18px 20px; background-color: #f8f9ff !important;">
                            <p class="email-text" style="margin: 0 0 10px; line-height: 1.6; color: #01183D !important; font-size: 14px;"><strong>🆔 ID de Solicitud:</strong> <code bgcolor="#ffffff" style="background-color: #ffffff !important; padding: 4px 8px; border-radius: 4px; font-family: 'Courier New', monospace; color: #01183D !important; font-size: 13px;">${quoteRequest.id}</code></p>
                            <p class="email-text" style="margin: 0; line-height: 1.6; color: #666666 !important; font-size: 14px;"><strong>📅 Recibido:</strong> ${new Date().toLocaleString('es-MX', { dateStyle: 'full', timeStyle: 'short' })}</p>
                          </td>
                        </tr>
                      </table>
                      
                      <!-- Action Buttons -->
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td align="center" style="padding: 10px 0;">
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                              <tr>
                                ${contactPhone ? `
                                <td style="padding: 0 5px;">
                                  <a href="https://wa.me/${whatsappNumber(contactPhone)}" style="display: inline-block; padding: 12px 24px; background: linear-gradient(135deg, #25D366 0%, #128C7E 100%); color: white; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px; line-height: 1.4;">📱 WhatsApp</a>
                                </td>
                                ` : ''}
                                ${contactEmail ? `
                                <td style="padding: 0 5px;">
                                  <a href="mailto:${contactEmail}" style="display: inline-block; padding: 12px 24px; background: linear-gradient(135deg, #003799 0%, #00D3FF 100%); color: white; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px; line-height: 1.4;">📧 Email</a>
                                </td>
                                ` : ''}
                              </tr>
                              <tr>
                                <td colspan="2" align="center" style="padding: 10px 5px 0;">
                                  <a href="${adminLink}" style="display: inline-block; padding: 12px 24px; background: linear-gradient(135deg, #01183D 0%, #003799 100%); color: white !important; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px; line-height: 1.4;">🎛️ Ver en Admin Panel</a>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>
                      
                    </td>
                  </tr>
                  
                  <!-- Footer -->
                  <tr>
                    <td style="background: linear-gradient(135deg, #01183D 0%, #003799 100%); padding: 22px 20px; text-align: center;">
                      <p style="color: rgba(255,255,255,0.95); margin: 0 0 4px; font-size: 14px; font-weight: 500; line-height: 1.4;">Gemini Software</p>
                      <p style="color: rgba(0,211,255,0.9); margin: 0; font-size: 13px; font-weight: 400; line-height: 1.4;">Desarrollo de Software y Sitios Web Profesionales</p>
                    </td>
                  </tr>
                  
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
`;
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
