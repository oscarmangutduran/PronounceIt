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

let cachedJwtSecret: string | null = null;

function getJwtSecret(): string {
  if (cachedJwtSecret) return cachedJwtSecret;

  const configured = (process.env.JWT_SECRET || '').trim();
  if (configured.length >= 32) {
    cachedJwtSecret = configured;
    return cachedJwtSecret;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      '[SECURITY] JWT_SECRET debe estar configurado con al menos 32 caracteres en producción.'
    );
  }

  // En desarrollo local generamos un secreto efímero por proceso (nunca un secreto fijo en código)
  cachedJwtSecret = crypto.randomBytes(48).toString('hex');
  console.warn(
    '[SECURITY] JWT_SECRET no configurado o demasiado corto (<32 chars). Usando secreto efímero para desarrollo local.'
  );
  return cachedJwtSecret;
}

/**
 * Verifica y decodifica un JWT firmado por este servidor.
 */
export function verifyToken(token: string): AuthPayload {
  return jwt.verify(token, getJwtSecret()) as AuthPayload;
}

// Caché de certificados X.509 oficiales de Google para verificar Firebase ID Tokens (RS256)
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedFirebaseCerts: Record<string, string> | null = null;
let cachedFirebaseCertsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedFirebaseCerts && now < cachedFirebaseCertsExpiresAt) {
    return cachedFirebaseCerts;
  }

  const response = await fetch(FIREBASE_CERTS_URL);
  if (!response.ok) {
    throw new Error(`No se pudieron descargar los certificados de Firebase (${response.status})`);
  }

  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedFirebaseCerts = certs;
  cachedFirebaseCertsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return certs;
}

/**
 * Verifica criptográficamente un Firebase ID Token usando los certificados públicos oficiales de Google.
 * No requiere credenciales de cuenta de servicio y valida firma RS256, `aud`, `iss`, `sub` y expiración.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<AuthPayload | null> {
  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    'pronounceit-56fe6'
  ).trim();

  if (!projectId) {
    return null;
  }

  const decodedComplete = jwt.decode(idToken, { complete: true }) as
    | { header?: { alg?: string; kid?: string } }
    | null;
  const kid = decodedComplete?.header?.kid;
  const alg = decodedComplete?.header?.alg;

  if (!kid || alg !== 'RS256') {
    return null;
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[kid];
  if (!cert) {
    return null;
  }

  const verified = jwt.verify(idToken, cert, {
    algorithms: ['RS256'],
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`,
  }) as jwt.JwtPayload & { email?: string; name?: string };

  const uid = typeof verified.sub === 'string' ? verified.sub.trim() : '';
  const email = typeof verified.email === 'string' ? verified.email.trim().toLowerCase() : '';
  if (!uid || !email) {
    return null;
  }

  const username =
    (typeof verified.name === 'string' && verified.name.trim()) ||
    email.split('@')[0] ||
    'Usuario';

  return {
    userId: uid,
    email,
    username,
  };
}

/**
 * Middleware que acepta tanto un JWT de Express como un Firebase ID Token verificado criptográficamente.
 */
export async function requireAnyAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No autorizado. Token no proporcionado.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'No autorizado. Token vacío.' });
    return;
  }

  try {
    req.user = verifyToken(token);
    next();
    return;
  } catch {
    // No es un JWT de Express válido; intentar verificación como Firebase ID Token
  }

  try {
    const firebaseUser = await verifyFirebaseIdToken(token);
    if (firebaseUser) {
      req.user = firebaseUser;
      next();
      return;
    }
  } catch (err: any) {
    console.warn('[Auth] Error verificando Firebase ID Token:', err?.message || err);
  }

  res.status(401).json({ error: 'Token inválido o expirado.' });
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
  return jwt.sign(payload, getJwtSecret(), { expiresIn } as jwt.SignOptions);
}
