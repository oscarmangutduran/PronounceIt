import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthPayload {
  userId: string;
  email: string;
  username: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

function resolveJwtSecret(): string {
  const configured = (process.env.JWT_SECRET || '').trim();
  if (configured.length >= 32) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      '[SECURITY] JWT_SECRET debe estar configurado con al menos 32 caracteres en producción.'
    );
  }

  // En desarrollo local generamos un secreto efímero por proceso (nunca un secreto fijo en código)
  const ephemeral = crypto.randomBytes(48).toString('hex');
  console.warn(
    '[SECURITY] JWT_SECRET no configurado o demasiado corto (<32 chars). Usando secreto efímero para desarrollo local.'
  );
  return ephemeral;
}

const JWT_SECRET = resolveJwtSecret();

/**
 * Verifica y decodifica un JWT firmado por este servidor.
 */
export function verifyToken(token: string): AuthPayload {
  return jwt.verify(token, JWT_SECRET) as AuthPayload;
}

/**
 * Middleware obligatorio: verifica el token JWT en el header Authorization.
 * Si el token es válido, adjunta `req.user`. En caso contrario responde 401.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No autorizado. Token no proporcionado.' });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    req.user = verifyToken(token);
    next();
  } catch (err: any) {
    if (err?.name === 'TokenExpiredError') {
      res.status(401).json({ error: 'Sesión expirada. Por favor inicia sesión de nuevo.' });
    } else {
      res.status(401).json({ error: 'Token inválido.' });
    }
  }
}

/**
 * Middleware opcional: valida el token si viene presente sin bloquear el paso.
 */
export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.split(' ')[1];
  try {
    req.user = verifyToken(token);
  } catch {
    // Token inválido o expirado: continuar sin req.user
  }
  next();
}

/**
 * Middleware administrativo para proteger rutas sensibles (reportes PII, envíos masivos).
 * Requiere cabecera `x-admin-key` coincidente con `process.env.ADMIN_API_KEY`.
 */
export function requireAdminKey(req: Request, res: Response, next: NextFunction): void {
  const expectedKey = (process.env.ADMIN_API_KEY || '').trim();
  if (!expectedKey) {
    res.status(503).json({
      error: 'Endpoint administrativo deshabilitado: ADMIN_API_KEY no está configurada en el servidor.',
    });
    return;
  }

  const providedHeader =
    (typeof req.headers['x-admin-key'] === 'string' ? req.headers['x-admin-key'] : '').trim();

  if (!providedHeader) {
    res.status(401).json({ error: 'No autorizado. Se requiere cabecera x-admin-key.' });
    return;
  }

  const expectedBuf = Buffer.from(expectedKey, 'utf8');
  const providedBuf = Buffer.from(providedHeader, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    res.status(403).json({ error: 'Acceso denegado. Clave administrativa inválida.' });
    return;
  }

  next();
}

/**
 * Middleware para endpoints ejecutados por Vercel Cron (Authorization: Bearer <CRON_SECRET>)
 * o manualmente por administradores (x-admin-key: <ADMIN_API_KEY>).
 */
export function requireCronOrAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = req.headers.authorization || '';

  if (cronSecret && authHeader.startsWith('Bearer ')) {
    const providedToken = authHeader.slice(7).trim();
    const expectedBuf = Buffer.from(cronSecret, 'utf8');
    const providedBuf = Buffer.from(providedToken, 'utf8');
    if (
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      next();
      return;
    }
  }

  requireAdminKey(req, res, next);
}

/**
 * Genera un token JWT firmado para un usuario.
 */
export function signToken(payload: AuthPayload): string {
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';
  return jwt.sign(payload, JWT_SECRET, { expiresIn } as jwt.SignOptions);
}
