import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';

import { prisma } from '../lib/prisma';

type StatusRow = { status: string; _count: { _all: number } };

const byStatus = (rows: StatusRow[]) => {
  const counts: Record<string, number> = {};
  let total = 0;
  for (const row of rows) {
    counts[row.status] = row._count._all;
    total += row._count._all;
  }
  return { total, byStatus: counts };
};

// ============================================
// DASHBOARD COUNTS (Admin)
// One request for every number the admin overview shows, so the totals stay
// exact even when the lists themselves are paginated.
// ============================================
export const getStats = async (_req: AuthRequest, res: Response) => {
  try {
    const [
      projectsTotal,
      projectsPublished,
      projectsFeatured,
      projectsInProgress,
      servicesTotal,
      servicesPublished,
      contacts,
      quotes,
      conversations,
    ] = await Promise.all([
      prisma.project.count(),
      prisma.project.count({ where: { published: true } }),
      prisma.project.count({ where: { featured: true } }),
      prisma.project.count({ where: { inProgress: true } }),
      prisma.service.count(),
      prisma.service.count({ where: { published: true } }),
      prisma.contact.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.quoteRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.chatConversation.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    res.json({
      success: true,
      data: {
        projects: {
          total: projectsTotal,
          published: projectsPublished,
          featured: projectsFeatured,
          inProgress: projectsInProgress,
        },
        services: { total: servicesTotal, published: servicesPublished },
        contacts: byStatus(contacts),
        quotes: byStatus(quotes),
        conversations: byStatus(conversations),
      },
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener las estadísticas',
    });
  }
};
