import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { AuthRequest } from '../middleware/auth';

import { prisma } from '../lib/prisma';

// Compared against when the email does not exist, so a wrong email takes as
// long as a wrong password and accounts cannot be discovered by timing
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

// ============================================
// LOGIN
// ============================================
export const login = async (req: Request, res: Response) => {
  try {
    // Stored emails may have capitals: exact match first, then ignoring case
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email y contraseña son requeridos',
      });
    }
    
    const user =
      (await prisma.user.findUnique({ where: { email } })) ??
      (await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } }));

    if (!user) {
      await bcrypt.compare(password, DUMMY_HASH);
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas',
      });
    }
    
    const isValidPassword = await bcrypt.compare(password, user.password);
    
    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas',
      });
    }
    
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      config.jwt.secret,
      { expiresIn: config.jwt.expiresIn } as jwt.SignOptions
    );
    
    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          avatar: user.avatar,
        },
      },
    });
  } catch (error) {
    console.error('Error in login:', error);
    res.status(500).json({
      success: false,
      message: 'Error al iniciar sesión',
    });
  }
};

// ============================================
// GET CURRENT USER
// ============================================
export const getCurrentUser = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'No autenticado',
      });
    }
    
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        avatar: true,
        createdAt: true,
      },
    });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado',
      });
    }
    
    res.json({
      success: true,
      data: user,
    });
  } catch (error) {
    console.error('Error getting current user:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener usuario',
    });
  }
};

// ============================================
// UPDATE PASSWORD
// ============================================
export const updatePassword = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'No autenticado',
      });
    }
    
    const { currentPassword, newPassword } = req.body;
    
    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Contraseña actual y nueva son requeridas',
      });
    }
    
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'La nueva contraseña debe tener al menos 8 caracteres',
      });
    }
    
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado',
      });
    }
    
    const isValidPassword = await bcrypt.compare(currentPassword, user.password);
    
    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: 'Contraseña actual incorrecta',
      });
    }
    
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    });
    
    res.json({
      success: true,
      message: 'Contraseña actualizada exitosamente',
    });
  } catch (error) {
    console.error('Error updating password:', error);
    res.status(500).json({
      success: false,
      message: 'Error al actualizar contraseña',
    });
  }
};

// ============================================
// SEED ADMIN USER (called on startup)
// ============================================
// Creates ADMIN_EMAIL's account when it does not exist (first start, or to
// regain access with a new address). Never with the public default password
// in production.
export const seedAdminUser = async () => {
  try {
    const existingAdmin = await prisma.user.findFirst({
      where: { email: { equals: config.admin.email, mode: 'insensitive' } },
    });

    if (!existingAdmin) {
      if (config.isProduction && config.admin.isDefaultPassword) {
        console.warn(`⚠️  No account for ADMIN_EMAIL (${config.admin.email}) and ADMIN_PASSWORD is not set: none was created.`);
        return;
      }
      const hashedPassword = await bcrypt.hash(config.admin.password, 10);
      
      await prisma.user.create({
        data: {
          email: config.admin.email,
          password: hashedPassword,
          name: 'Administrador',
          role: 'ADMIN',
        },
      });
      
      console.log('✅ Admin user created');
    }
  } catch (error) {
    console.error('Error seeding admin user:', error);
  }
};
