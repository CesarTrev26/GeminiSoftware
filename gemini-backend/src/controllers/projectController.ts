import { Request, Response } from 'express';
import slugify from 'slugify';
import { prisma } from '../lib/prisma';
import { AuthRequest, hasValidToken } from '../middleware/auth';
import { contentChanged } from '../services/siteRebuild';
import { removeUnusedImages } from '../services/uploads';

// Helper to parse JSON strings safely
const parseJSON = (str: string | null | undefined, fallback: any = []) => {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
};

// ============================================
// GET ALL PROJECTS (Public)
// ============================================
export const getAllProjects = async (req: Request, res: Response) => {
  try {
    const { category, featured, limit, page = '1' } = req.query;
    
    // Check if user is authenticated (for admin panel): the token must verify,
    // a missing or invalid one just means the public (published only) view
    const isAuthenticated = hasValidToken(req);
    
    // Only filter by published if not authenticated (public view)
    const where: any = isAuthenticated ? {} : { published: true };
    
    if (category && category !== 'Todos') {
      where.category = category as string;
    }
    
    if (featured === 'true') {
      where.featured = true;
    }
    
    const take = limit ? parseInt(limit as string, 10) : undefined;
    const skip = take ? (parseInt(page as string, 10) - 1) * take : undefined;
    
    const [projects, total] = await Promise.all([
      prisma.project.findMany({
        where,
        orderBy: [
          { featured: 'desc' },
          { order: 'asc' },
          { createdAt: 'desc' },
        ],
        take,
        skip,
        include: {
          images: {
            orderBy: { order: 'asc' },
          },
        },
      }),
      prisma.project.count({ where }),
    ]);
    
    // Parse JSON fields
    const formattedProjects = projects.map(project => ({
      ...project,
      tags: parseJSON(project.tags),
      results: parseJSON(project.results),
    }));
    
    res.json({
      success: true,
      data: formattedProjects,
      pagination: {
        total,
        page: parseInt(page as string, 10),
        pages: take ? Math.ceil(total / take) : 1,
      },
    });
  } catch (error) {
    console.error('Error fetching projects:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener los proyectos',
    });
  }
};

// ============================================
// GET SINGLE PROJECT (Public)
// ============================================
export const getProject = async (req: Request, res: Response) => {
  try {
    const { slug } = req.params;
    
    const project = await prisma.project.findFirst({
      where: {
        OR: [
          { slug },
          { id: slug },
        ],
        published: true,
      },
      include: {
        images: {
          orderBy: { order: 'asc' },
        },
        author: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
      },
    });
    
    if (!project) {
      return res.status(404).json({
        success: false,
        message: 'Proyecto no encontrado',
      });
    }
    
    res.json({
      success: true,
      data: {
        ...project,
        tags: parseJSON(project.tags),
        results: parseJSON(project.results),
      },
    });
  } catch (error) {
    console.error('Error fetching project:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener el proyecto',
    });
  }
};

// ============================================
// CREATE PROJECT (Admin)
// ============================================
export const createProject = async (req: AuthRequest, res: Response) => {
  try {
    const {
      title,
      subtitle,
      category,
      client,
      description,
      longDescription,
      tags,
      results,
      images,
      year,
      duration,
      website,
      projectType,
      inProgress,
      featured,
      published,
      order,
    } = req.body;
    
    if (!title || !category || !description) {
      return res.status(400).json({
        success: false,
        message: 'Título, categoría y descripción son requeridos',
      });
    }
    
    // Use the slug written in the admin panel; fall back to the title
    let slug =
      (typeof req.body.slug === 'string' && slugify(req.body.slug, { lower: true, strict: true })) ||
      slugify(title, { lower: true, strict: true });
    
    // Check if slug exists
    const existing = await prisma.project.findUnique({ where: { slug } });
    if (existing) {
      slug = `${slug}-${Date.now()}`;
    }
    
    const project = await prisma.project.create({
      data: {
        slug,
        title,
        subtitle,
        category,
        client,
        description,
        longDescription,
        tags: JSON.stringify(tags || []),
        results: JSON.stringify(results || []),
        year,
        duration,
        website,
        projectType,
        inProgress: inProgress || false,
        featured: featured || false,
        published: published !== false,
        order: order || 0,
        authorId: req.user?.id,
        publishedAt: published !== false ? new Date() : null,
      },
    });
    
    // Handle images if provided
    if (images && Array.isArray(images) && images.length > 0) {
      await prisma.projectImage.createMany({
        data: images.map((img: any, index: number) => ({
          projectId: project.id,
          url: img.url,
          alt: img.alt || null,
          caption: img.caption || null,
          order: index,
        })),
      });
    }
    
    // The chat assistant describes the portfolio from this data
    contentChanged('project');

    // Fetch created project with images
    const createdProject = await prisma.project.findUnique({
      where: { id: project.id },
      include: {
        images: {
          orderBy: { order: 'asc' },
        },
      },
    });
    
    res.status(201).json({
      success: true,
      data: {
        ...createdProject,
        tags: parseJSON(createdProject!.tags),
        results: parseJSON(createdProject!.results),
      },
      message: 'Proyecto creado exitosamente',
    });
  } catch (error) {
    console.error('Error creating project:', error);
    res.status(500).json({
      success: false,
      message: 'Error al crear el proyecto',
    });
  }
};

// ============================================
// UPDATE PROJECT (Admin)
// ============================================
export const updateProject = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const {
      title,
      subtitle,
      category,
      client,
      description,
      longDescription,
      tags,
      results,
      images,
      year,
      duration,
      website,
      projectType,
      inProgress,
      featured,
      published,
      order,
    } = req.body;
    
    const existing = await prisma.project.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Proyecto no encontrado',
      });
    }
    
    // The slug is the public URL of the project, so it only changes when the
    // admin edits it on purpose. Renaming the project keeps its URL.
    let slug = existing.slug;
    const requestedSlug =
      typeof req.body.slug === 'string' ? slugify(req.body.slug, { lower: true, strict: true }) : '';
    if (requestedSlug && requestedSlug !== existing.slug) {
      slug = requestedSlug;
      const slugExists = await prisma.project.findFirst({
        where: { slug, id: { not: id } },
      });
      if (slugExists) {
        slug = `${slug}-${Date.now()}`;
      }
    }
    
    await prisma.project.update({
      where: { id },
      data: {
        slug,
        title,
        subtitle,
        category,
        client,
        description,
        longDescription,
        tags: tags ? JSON.stringify(tags) : undefined,
        results: results ? JSON.stringify(results) : undefined,
        year,
        duration,
        website,
        projectType,
        inProgress,
        featured,
        published,
        order,
        publishedAt: published && !existing.publishedAt ? new Date() : existing.publishedAt,
      },
      include: {
        images: true,
      },
    });
    
    // Handle images if provided
    if (images && Array.isArray(images)) {
      const previousUrls = (await prisma.projectImage.findMany({ where: { projectId: id }, select: { url: true } })).map(
        (image) => image.url,
      );
      const keptUrls = new Set(images.map((img: { url?: string }) => img?.url).filter(Boolean));

      // Replace images atomically so a bad image cannot leave the project with none
      await prisma.$transaction([
        // Delete existing images
        prisma.projectImage.deleteMany({
          where: { projectId: id },
        }),
        // Create new images
        ...(images.length > 0
          ? [
              prisma.projectImage.createMany({
                data: images.map((img: any, index: number) => ({
                  projectId: id,
                  url: img.url,
                  alt: img.alt || null,
                  caption: img.caption || null,
                  order: index,
                })),
              }),
            ]
          : []),
      ]);

      // Files of images removed from the project are deleted from disk
      void removeUnusedImages(previousUrls.filter((url) => !keptUrls.has(url))).catch((error) =>
        console.warn('[uploads] Cleanup after project update failed:', error),
      );
    }

    contentChanged('project');

    // Fetch updated project with images
    const updatedProject = await prisma.project.findUnique({
      where: { id },
      include: {
        images: {
          orderBy: { order: 'asc' },
        },
      },
    });
    
    res.json({
      success: true,
      data: {
        ...updatedProject,
        tags: parseJSON(updatedProject!.tags),
        results: parseJSON(updatedProject!.results),
      },
      message: 'Proyecto actualizado exitosamente',
    });
  } catch (error) {
    console.error('Error updating project:', error);
    res.status(500).json({
      success: false,
      message: 'Error al actualizar el proyecto',
    });
  }
};

// ============================================
// DELETE PROJECT (Admin)
// ============================================
export const deleteProject = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    
    const existing = await prisma.project.findUnique({ where: { id }, include: { images: { select: { url: true } } } });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Proyecto no encontrado',
      });
    }

    // Image rows go with the project (onDelete: Cascade); their files are
    // removed afterwards unless another project uses them
    await prisma.project.delete({ where: { id } });
    void removeUnusedImages([...existing.images.map((image) => image.url), existing.thumbnail ?? '']).catch((error) =>
      console.warn('[uploads] Cleanup after project delete failed:', error),
    );
    contentChanged('project');

    res.json({
      success: true,
      message: 'Proyecto eliminado exitosamente',
    });
  } catch (error) {
    console.error('Error deleting project:', error);
    res.status(500).json({
      success: false,
      message: 'Error al eliminar el proyecto',
    });
  }
};

// ============================================
// GET CATEGORIES
// ============================================
export const getCategories = async (req: Request, res: Response) => {
  try {
    const categories = await prisma.project.findMany({
      where: { published: true },
      select: { category: true },
      distinct: ['category'],
    });
    
    res.json({
      success: true,
      data: categories.map(c => c.category),
    });
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener las categorías',
    });
  }
};

// ============================================
// ADD PROJECT IMAGE (Admin)
// ============================================
export const addProjectImage = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { url, alt, caption, order } = req.body;
    
    const project = await prisma.project.findUnique({ where: { id } });
    if (!project) {
      return res.status(404).json({
        success: false,
        message: 'Proyecto no encontrado',
      });
    }
    
    const image = await prisma.projectImage.create({
      data: {
        projectId: id,
        url,
        alt,
        caption,
        order: order || 0,
      },
    });
    
    res.status(201).json({
      success: true,
      data: image,
      message: 'Imagen agregada exitosamente',
    });
  } catch (error) {
    console.error('Error adding project image:', error);
    res.status(500).json({
      success: false,
      message: 'Error al agregar la imagen',
    });
  }
};

// ============================================
// DELETE PROJECT IMAGE (Admin)
// ============================================
export const deleteProjectImage = async (req: AuthRequest, res: Response) => {
  try {
    const { imageId } = req.params;
    
    await prisma.projectImage.delete({ where: { id: imageId } });
    
    res.json({
      success: true,
      message: 'Imagen eliminada exitosamente',
    });
  } catch (error) {
    console.error('Error deleting project image:', error);
    res.status(500).json({
      success: false,
      message: 'Error al eliminar la imagen',
    });
  }
};
