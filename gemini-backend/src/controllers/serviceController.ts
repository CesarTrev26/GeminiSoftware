import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import slugify from 'slugify';
import { hasValidToken } from '../middleware/auth';

import { prisma } from '../lib/prisma';
import { contentChanged } from '../services/siteRebuild';

// `features` is a String column holding a JSON array
const serializeList = (value: unknown): string | null => {
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === 'string') return value;
  return null;
};

// Prisma error codes: unique constraint failed / record not found
const isPrismaError = (error: unknown, code: string): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

const toSlug = (value: unknown): string =>
  typeof value === 'string' ? slugify(value, { lower: true, strict: true }) : '';

// Get all services. Visitors get the published ones; the admin panel (valid
// token) also gets the drafts so they can be edited and published again.
export const getAllServices = async (req: Request, res: Response) => {
  try {
    const services = await prisma.service.findMany({
      where: hasValidToken(req) ? {} : { published: true },
      orderBy: { order: 'asc' },
    });

    res.json({
      success: true,
      data: services,
    });
  } catch (error) {
    console.error('Error fetching services:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener servicios',
    });
  }
};

// Get single service by slug
export const getServiceBySlug = async (req: Request, res: Response) => {
  try {
    const { slug } = req.params;
    
    const service = await prisma.service.findUnique({
      where: { slug },
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: 'Servicio no encontrado',
      });
    }

    res.json({
      success: true,
      data: service,
    });
  } catch (error) {
    console.error('Error fetching service:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener servicio',
    });
  }
};

// Admin: Create service
export const createService = async (req: Request, res: Response) => {
  try {
    const { title, description, icon, features, published, order } = req.body;
    const slug = toSlug(req.body.slug) || toSlug(title);

    if (!title || !description || !slug) {
      return res.status(400).json({
        success: false,
        message: 'Título y descripción son requeridos',
      });
    }

    const service = await prisma.service.create({
      data: {
        title,
        slug,
        description,
        icon,
        features: serializeList(features),
        published: published ?? true,
        order: order ?? 0,
      },
    });

    contentChanged('service');
    res.status(201).json({
      success: true,
      data: service,
    });
  } catch (error) {
    if (isPrismaError(error, 'P2002')) {
      return res.status(409).json({
        success: false,
        message: 'Ya existe un servicio con ese slug',
      });
    }
    console.error('Error creating service:', error);
    res.status(500).json({
      success: false,
      message: 'Error al crear servicio',
    });
  }
};

// Admin: Update service
export const updateService = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { title, description, icon, features, published, order } = req.body;
    // Undefined keeps the current slug; an empty one is ignored as well
    const slug = toSlug(req.body.slug) || undefined;

    const service = await prisma.service.update({
      where: { id },
      data: {
        title,
        slug,
        description,
        icon,
        features: features === undefined ? undefined : serializeList(features),
        published,
        order,
      },
    });

    contentChanged('service');
    res.json({
      success: true,
      data: service,
    });
  } catch (error) {
    if (isPrismaError(error, 'P2002')) {
      return res.status(409).json({
        success: false,
        message: 'Ya existe un servicio con ese slug',
      });
    }
    if (isPrismaError(error, 'P2025')) {
      return res.status(404).json({
        success: false,
        message: 'Servicio no encontrado',
      });
    }
    console.error('Error updating service:', error);
    res.status(500).json({
      success: false,
      message: 'Error al actualizar servicio',
    });
  }
};

// Admin: Delete service
export const deleteService = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    await prisma.service.delete({
      where: { id },
    });

    contentChanged('service');
    res.json({
      success: true,
      message: 'Servicio eliminado correctamente',
    });
  } catch (error) {
    if (isPrismaError(error, 'P2025')) {
      return res.status(404).json({
        success: false,
        message: 'Servicio no encontrado',
      });
    }
    console.error('Error deleting service:', error);
    res.status(500).json({
      success: false,
      message: 'Error al eliminar servicio',
    });
  }
};
