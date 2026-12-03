import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { config } from '../config';
import { CONTACT_STATUSES, normalizeStatus } from '../constants/statuses';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth';
import { actions, button, card, formatDateTime, layout, mailto, note, paragraph, quote, rows, steps, tel } from '../services/emailTemplates';
import { sendMail } from '../services/mailer';
import { cleanString, escapeHtml, isEmail, whatsappNumber } from '../utils/text';

const notFound = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';

// ============================================
// CREATE CONTACT (Public)
// ============================================
export const createContact = async (req: Request, res: Response) => {
  try {
    const name = cleanString(req.body?.name, 120);
    const email = cleanString(req.body?.email, 254)?.toLowerCase();
    const phone = cleanString(req.body?.phone, 40);
    const service = cleanString(req.body?.service, 120);
    const message = cleanString(req.body?.message, 5000);

    if (!name || !email || !message) {
      return res.status(400).json({
        success: false,
        message: 'Nombre, email y mensaje son requeridos',
      });
    }
    if (!isEmail(email)) {
      return res.status(400).json({
        success: false,
        message: 'El correo electrónico no es válido',
      });
    }

    const contact = await prisma.contact.create({
      data: {
        name,
        email,
        phone,
        service,
        message,
        source: cleanString(req.headers.referer, 300) || 'direct',
        ip: req.ip,
        userAgent: cleanString(req.headers['user-agent'], 300),
      },
    });

    // Emails go out after the response: a slow mail server must not make the
    // visitor wait, and the message is already saved either way
    res.status(201).json({
      success: true,
      message: '¡Mensaje enviado con éxito! Te contactaremos pronto.',
    });

    void notifyNewContact({ id: contact.id, name, email, phone, service, message });
  } catch (error) {
    console.error('Error creating contact:', error);
    res.status(500).json({
      success: false,
      message: 'Error al enviar el mensaje. Por favor intenta de nuevo.',
    });
  }
};

interface NewContact {
  id: string;
  name: string;
  email: string;
  phone?: string;
  service?: string;
  message: string;
}

async function notifyNewContact(contact: NewContact): Promise<void> {
  const firstName = contact.name.split(' ')[0];
  const service = contact.service || 'Consulta general';

  await sendMail({
    to: config.email.recipients.forms,
    replyTo: contact.email,
    subject: `🚀 Nuevo contacto: ${contact.name} - ${service}`,
    html: layout({
      preheader: contact.message.slice(0, 120),
      eyebrow: 'Nuevo contacto · Formulario del sitio',
      title: ['Nuevo mensaje de ', { accent: contact.name }],
      lead: `${service}. Si respondes a este correo, la respuesta le llega directo a ${firstName}.`,
      hero: actions(
        button(`mailto:${contact.email}`, 'Responder por correo'),
        contact.phone ? button(`https://wa.me/${whatsappNumber(contact.phone)}`, 'WhatsApp', 'whatsapp') : '',
        button(`${config.adminUrl}#contactos/${encodeURIComponent(contact.id)}`, 'Ver en el panel', 'ghost'),
      ),
      body: [
        card('Mensaje', quote(contact.message)),
        card(
          'Datos de contacto',
          rows([
            ['Nombre', contact.name],
            ['Correo', mailto(contact.email), true],
            ['Teléfono', contact.phone ? tel(contact.phone) : null, true],
            ['Servicio', service],
          ]),
        ),
        note(`Recibido el ${escapeHtml(formatDateTime())}`),
      ].join(''),
      audience: 'team',
    }),
  });

  // Confirmation for the visitor. It never repeats their message: anyone can
  // type someone else's address in the form.
  const whatsappUrl = `https://wa.me/${whatsappNumber(config.company.whatsapp)}`;
  await sendMail({
    to: contact.email,
    subject: '¡Gracias por contactar a Gemini Software!',
    html: layout({
      preheader: 'Recibimos tu mensaje y te responderemos en menos de 24 horas.',
      eyebrow: 'Mensaje recibido',
      title: ['¡Gracias, ', { accent: firstName }, '!'],
      lead: 'Recibimos tu mensaje y te responderemos en menos de 24 horas.',
      hero: actions(button(whatsappUrl, 'Escríbenos por WhatsApp', 'whatsapp'), button(`${config.siteUrl}/portfolio`, 'Ver proyectos', 'ghost')),
      body: [
        card(
          'Lo que sigue',
          steps([
            ['Revisamos tu mensaje', 'Lo leemos con calma para entender lo que necesitas.'],
            [
              'Te respondemos en menos de 24 horas',
              contact.phone ? 'Por correo o al teléfono que nos dejaste.' : 'Por correo, a esta misma dirección.',
            ],
            ['Platicamos de tu proyecto', 'Resolvemos tus dudas y te proponemos el siguiente paso.'],
          ]),
        ),
        card(
          '¿Tienes prisa?',
          paragraph('Escríbenos directo, con gusto te atendemos:') +
            rows([
              ['WhatsApp', `<a href="${escapeHtml(whatsappUrl)}" style="color:#0a5cff;text-decoration:none;">${escapeHtml(config.company.whatsapp)}</a>`, true],
              ['Correo', mailto(config.company.email), true],
              ['Horario', config.company.hours],
            ]),
        ),
        note('Saludos,<br>El equipo de <strong>Gemini Software</strong>'),
      ].join(''),
      audience: 'visitor',
    }),
  });
}


// ============================================
// GET ALL CONTACTS (Admin)
// ============================================
export const getAllContacts = async (req: AuthRequest, res: Response) => {
  try {
    const status = req.query.status ? normalizeStatus(req.query.status, CONTACT_STATUSES) : undefined;
    const take = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? '20'), 10) || 20, 1), 100);
    const page = Math.max(Number.parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const where = status ? { status } : {};

    const [contacts, total] = await Promise.all([
      prisma.contact.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip: (page - 1) * take,
        include: {
          assignedTo: {
            select: { id: true, name: true },
          },
        },
      }),
      prisma.contact.count({ where }),
    ]);

    res.json({
      success: true,
      data: contacts,
      pagination: {
        total,
        page,
        pages: Math.ceil(total / take),
      },
    });
  } catch (error) {
    console.error('Error fetching contacts:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener los contactos',
    });
  }
};

// ============================================
// UPDATE CONTACT STATUS (Admin)
// ============================================
export const updateContactStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const data: Prisma.ContactUncheckedUpdateInput = {};

    if (req.body?.status !== undefined) {
      const status = normalizeStatus(req.body.status, CONTACT_STATUSES);
      if (!status) {
        return res.status(400).json({ success: false, message: 'Estado inválido' });
      }
      data.status = status;
    }
    if (req.body?.notes !== undefined) {
      data.notes = req.body.notes === null ? null : (cleanString(req.body.notes, 5000) ?? null);
    }
    if (req.body?.assignedToId !== undefined) {
      data.assignedToId = typeof req.body.assignedToId === 'string' ? req.body.assignedToId : null;
    }

    const contact = await prisma.contact.update({ where: { id }, data });

    res.json({
      success: true,
      data: contact,
      message: 'Contacto actualizado',
    });
  } catch (error) {
    if (notFound(error)) {
      return res.status(404).json({ success: false, message: 'Contacto no encontrado' });
    }
    console.error('Error updating contact:', error);
    res.status(500).json({
      success: false,
      message: 'Error al actualizar el contacto',
    });
  }
};

// ============================================
// DELETE CONTACT (Admin)
// ============================================
export const deleteContact = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    await prisma.contact.delete({ where: { id } });

    res.json({
      success: true,
      message: 'Contacto eliminado',
    });
  } catch (error) {
    if (notFound(error)) {
      return res.status(404).json({ success: false, message: 'Contacto no encontrado' });
    }
    console.error('Error deleting contact:', error);
    res.status(500).json({
      success: false,
      message: 'Error al eliminar el contacto',
    });
  }
};
