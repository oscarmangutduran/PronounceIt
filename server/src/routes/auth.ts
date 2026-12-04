import { Router, Request, Response } from 'express';
import { getDb, saveDb, UserRecord } from '../db.js';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { requireAuth, requireAnyAuth, signToken } from '../middleware/auth.js';
import {
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendPasswordChangedEmail,
  sendAccountDeletedEmail,
  isSmtpConfigured,
} from '../services/emailService.js';

const router = Router();
const SALT_ROUNDS = 12;

function sanitizeUser(user: UserRecord) {
  const { password, ...safeUser } = user;
  return safeUser;
}

function isBcryptHash(value: string): boolean {
  return /^\$2[aby]\$/.test(value);
}

/**
 * Compara contraseña en texto plano contra el hash almacenado.
 * Soporta migración transparente a bcrypt solo si el valor guardado era legacy.
 */
async function verifyPassword(
  plain: string,
  stored: string
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!stored) return { valid: false, needsRehash: false };
  if (isBcryptHash(stored)) {
    const valid = await bcrypt.compare(plain, stored);
    return { valid, needsRehash: false };
  }
  const plainBuf = Buffer.from(plain, 'utf8');
  const storedBuf = Buffer.from(stored, 'utf8');
  const valid =
    plainBuf.length === storedBuf.length && crypto.timingSafeEqual(plainBuf, storedBuf);
  return { valid, needsRehash: valid };
}

function generateSecureTempPassword(): string {
  return crypto.randomBytes(9).toString('base64url');
}

// ─────────────────────────────────────────────
// POST /api/auth/register
// ─────────────────────────────────────────────
router.post('/register', async (req: Request, res: Response) => {
  try {
    const { email, username, password } = req.body || {};
    if (!email || !username) {
      return res.status(400).json({ error: 'El email y el nombre de usuario son obligatorios.' });
    }

    const db = await getDb();
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanUsername = String(username).trim();

    if (!cleanEmail.includes('@') || cleanUsername.length < 2) {
      return res.status(400).json({ error: 'Formato de correo o nombre de usuario inválido.' });
    }

    const existing = db.users.find(
      (u) =>
        u.email.toLowerCase() === cleanEmail ||
        u.username.toLowerCase() === cleanUsername.toLowerCase()
    );
    if (existing) {
      return res.status(409).json({
        error: 'Ya existe una cuenta con este correo o nombre de usuario.',
      });
    }

    const hasCustomPassword = typeof password === 'string' && password.trim().length >= 6;
    if (password !== undefined && !hasCustomPassword) {
      return res.status(400).json({
        error: 'La contraseña debe tener al menos 6 caracteres.',
      });
    }

    const generatedTemp = hasCustomPassword ? undefined : generateSecureTempPassword();
    const rawPassword = hasCustomPassword ? password.trim() : generatedTemp!;
    const hashedPassword = await bcrypt.hash(rawPassword, SALT_ROUNDS);

    const newUser: UserRecord = {
      id: 'usr_' + crypto.randomUUID().slice(0, 12),
      email: cleanEmail,
      username: cleanUsername,
      password: hashedPassword,
      must_change_password: !hasCustomPassword,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    db.users.push(newUser);
    await saveDb();

    let emailSent = false;
    try {
      emailSent = await sendWelcomeEmail(newUser.email, newUser.username, generatedTemp);
    } catch (err) {
      console.error('Error enviando email de bienvenida:', err);
    }

    const token = signToken({
      userId: newUser.id,
      email: newUser.email,
      username: newUser.username,
    });

    return res.status(201).json({
      success: true,
      token,
      message: hasCustomPassword
        ? 'Cuenta creada con éxito.'
        : 'Cuenta creada con éxito. Se ha enviado una contraseña temporal segura a tu correo electrónico.',
      emailSent,
      user: sanitizeUser(newUser),
    });
  } catch (error) {
    console.error('Error en /api/auth/register:', error);
    return res.status(500).json({ error: 'Error interno del servidor al registrar usuario.' });
  }
});

// ─────────────────────────────────────────────
// POST /api/auth/login
// ─────────────────────────────────────────────
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { emailOrUsername, password } = req.body || {};
    if (!emailOrUsername || !password || typeof password !== 'string') {
      return res.status(400).json({ error: 'Credenciales incompletas.' });
    }

    const db = await getDb();
    const term = String(emailOrUsername).trim().toLowerCase();

    const user = db.users.find(
      (u) => u.email.toLowerCase() === term || u.username.toLowerCase() === term
    );

    if (!user) {
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
    }

    const { valid, needsRehash } = await verifyPassword(password.trim(), user.password);

    if (!valid) {
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
    }

    if (needsRehash) {
      console.log(`🔒 [AUTH] Migrando contraseña legacy a bcrypt para: ${user.email}`);
      user.password = await bcrypt.hash(password.trim(), SALT_ROUNDS);
      user.updated_at = new Date().toISOString();
      await saveDb();
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      username: user.username,
    });

    const mustChange = Boolean(user.must_change_password);

    return res.json({
      success: true,
      token,
      user: {
        ...sanitizeUser(user),
        must_change_password: mustChange,
      },
      mustChangePassword: mustChange,
    });
  } catch (error) {
    console.error('Error en /api/auth/login:', error);
    return res.status(500).json({ error: 'Error interno del servidor al iniciar sesión.' });
  }
});

// ─────────────────────────────────────────────
// POST /api/auth/change-password (PROTEGIDA CON JWT)
// ─────────────────────────────────────────────
router.post('/change-password', requireAuth, async (req: Request, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || typeof newPassword !== 'string' || newPassword.trim().length < 6) {
      return res.status(400).json({
        error: 'La nueva contraseña debe tener al menos 6 caracteres.',
      });
    }

    const db = await getDb();
    const user = db.users.find((u) => u.id === req.user!.userId);

    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    // Si no está en cambio obligatorio inicial, exigir verificación de la contraseña actual
    if (!user.must_change_password) {
      if (!currentPassword || typeof currentPassword !== 'string') {
        return res.status(400).json({ error: 'Debes indicar tu contraseña actual.' });
      }
      const { valid } = await verifyPassword(currentPassword.trim(), user.password);
      if (!valid) {
        return res.status(401).json({ error: 'La contraseña actual no es correcta.' });
      }
    }

    user.password = await bcrypt.hash(newPassword.trim(), SALT_ROUNDS);
    user.must_change_password = false;
    user.updated_at = new Date().toISOString();

    await saveDb();

    let emailSent = false;
    try {
      emailSent = await sendPasswordChangedEmail(user.email, user.username);
    } catch (err) {
      console.error('Error enviando email de cambio de contraseña:', err);
    }

    return res.json({
      success: true,
      emailSent,
      message: emailSent
        ? 'Contraseña cambiada exitosamente. Te hemos enviado un correo de confirmación.'
        : 'Contraseña cambiada exitosamente.',
      user: sanitizeUser(user),
    });
  } catch (error) {
    console.error('Error en /api/auth/change-password:', error);
    return res.status(500).json({ error: 'Error interno al cambiar contraseña.' });
  }
});

// ─────────────────────────────────────────────
// POST /api/auth/notify-password-changed (JWT o Firebase ID Token verificado)
// Envía el correo de confirmación de cambio de contraseña al email verificado del token.
// Nunca acepta un correo arbitrario en el body para evitar abuso como relay de correo.
// ─────────────────────────────────────────────
router.post('/notify-password-changed', requireAnyAuth, async (req: Request, res: Response) => {
  try {
    const verifiedEmail = req.user?.email;
    const verifiedUsername =
      (typeof req.body?.username === 'string' && req.body.username.trim().slice(0, 60)) ||
      req.user?.username ||
      'Usuario';

    if (!verifiedEmail) {
      return res.status(400).json({ error: 'El token autenticado no contiene un correo electrónico válido.' });
    }

    const emailSent = await sendPasswordChangedEmail(verifiedEmail, verifiedUsername);
    return res.json({
      success: true,
      emailSent,
      message: emailSent
        ? 'Correo de confirmación de cambio de contraseña enviado.'
        : 'Contraseña actualizada, pero el servicio SMTP no está configurado en el servidor.',
    });
  } catch (error) {
    console.error('Error en /api/auth/notify-password-changed:', error);
    return res.status(500).json({ error: 'Error interno al enviar notificación de cambio de contraseña.' });
  }
});

// ─────────────────────────────────────────────
// POST /api/auth/reset-password
// Genera contraseña temporal criptográficamente aleatoria y la envía solo por email.
// Nunca permite fijar contraseñas sin autenticación ni expone la clave en la respuesta.
// ─────────────────────────────────────────────
router.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const { emailOrUsername } = req.body || {};
    if (!emailOrUsername || typeof emailOrUsername !== 'string') {
      return res.status(400).json({
        error: 'Debes proporcionar tu correo electrónico o nombre de usuario.',
      });
    }

    if (!isSmtpConfigured()) {
      console.warn('⚠️ [AUTH] /api/auth/reset-password rechazado: faltan variables SMTP en el servidor.');
      return res.status(503).json({
        success: false,
        error: 'El servicio de envío de correos (SMTP) no está configurado en el servidor.',
      });
    }

    const db = await getDb();
    const term = emailOrUsername.trim().toLowerCase();

    const user = db.users.find(
      (u) => u.email.toLowerCase() === term || u.username.toLowerCase() === term
    );

    if (user) {
      const tempPassword = generateSecureTempPassword();
      user.password = await bcrypt.hash(tempPassword, SALT_ROUNDS);
      user.must_change_password = true;
      user.updated_at = new Date().toISOString();
      await saveDb();

      try {
        const sent = await sendPasswordResetEmail(user.email, user.username, tempPassword);
        if (!sent) {
          console.warn(`⚠️ [AUTH] No se pudo entregar correo de restablecimiento a ${user.email} (SMTP no configurado o rechazado).`);
        }
      } catch (err) {
        console.error('Error enviando email de restablecimiento de contraseña:', err);
      }
    }

    // Respuesta genérica para evitar enumeración de usuarios
    return res.json({
      success: true,
      message:
        'Si existe una cuenta asociada a esos datos, hemos enviado las instrucciones de restablecimiento a tu correo electrónico.',
    });
  } catch (error) {
    console.error('Error en /api/auth/reset-password:', error);
    return res.status(500).json({ error: 'Error interno al restablecer la contraseña.' });
  }
});

// ─────────────────────────────────────────────
// PUT /api/auth/profile (PROTEGIDA CON JWT)
// ─────────────────────────────────────────────
router.put('/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const { username, avatar_url } = req.body || {};
    const db = await getDb();
    const user = db.users.find((u) => u.id === req.user!.userId);

    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    if (typeof username === 'string' && username.trim()) {
      user.username = username.trim().slice(0, 60);
    }
    if (avatar_url !== undefined && (typeof avatar_url === 'string' || avatar_url === null)) {
      user.avatar_url = avatar_url || undefined;
    }
    user.updated_at = new Date().toISOString();

    await saveDb();

    return res.json({
      success: true,
      user: sanitizeUser(user),
    });
  } catch (error) {
    console.error('Error en /api/auth/profile:', error);
    return res.status(500).json({ error: 'Error interno al actualizar perfil.' });
  }
});

// ─────────────────────────────────────────────
// DELETE /api/auth/delete-account (PROTEGIDA CON JWT)
// ─────────────────────────────────────────────
router.delete('/delete-account', requireAuth, async (req: Request, res: Response) => {
  try {
    const authUserId = req.user!.userId;
    const db = await getDb();
    const userIndex = db.users.findIndex((u) => u.id === authUserId);

    if (userIndex === -1) {
      return res.status(404).json({ error: 'Cuenta no encontrada.' });
    }

    const targetUser = db.users[userIndex];
    const targetUserId = targetUser.id;
    const userEmailToSend = targetUser.email;
    const userNameToSend = targetUser.username || 'Usuario';

    if (!Array.isArray(db.deletedUsers)) db.deletedUsers = [];
    db.deletedUsers.push({
      id: targetUserId,
      email: userEmailToSend,
      username: userNameToSend,
      created_at: targetUser.created_at,
      deleted_at: new Date().toISOString(),
    });

    db.users.splice(userIndex, 1);
    db.words = db.words.filter((w) => w.userId !== targetUserId);
    db.tests = db.tests.filter((t) => t.userId !== targetUserId);

    await saveDb();

    if (userEmailToSend) {
      try {
        await sendAccountDeletedEmail(userEmailToSend, userNameToSend);
      } catch (err) {
        console.error('Error enviando email de confirmación de baja:', err);
      }
    }

    return res.json({
      success: true,
      message: 'Cuenta dada de baja exitosamente.',
    });
  } catch (error) {
    console.error('Error en /api/auth/delete-account:', error);
    return res.status(500).json({ error: 'Error interno al dar de baja la cuenta.' });
  }
});

export default router;
