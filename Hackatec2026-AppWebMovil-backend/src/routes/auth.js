import crypto from 'crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { query, queryOne } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { authenticateJWT, getAuthToken } from '../middleware/auth.js';
import { loginRateLimiter } from '../middleware/security.js';
import { validateRequired, successResponse } from '../utils/validation.js';
import { renewEmployeeQr } from '../utils/qrScheduler.js';
import {
  getJwtSecret,
  getAuthCookieOptions,
  getClearCookieOptions,
  hashPassword,
  verifyPassword,
  registerSessionToken,
  revokeSessionToken,
  JWT_EXPIRES_IN,
  SESSION_DURATION_MS,
  SESSION_DURATION_SECONDS,
} from '../utils/security.js';

const router = express.Router();
const JWT_SECRET = getJwtSecret();

router.post('/login', loginRateLimiter, asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};

  const emailLower = String(email ?? '').trim().toLowerCase();
  validateRequired({ email: emailLower, password }, ['email', 'password']);

  if (typeof password !== 'string') {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'Formato de credenciales inválido',
      timestamp: new Date().toISOString(),
    });
  }

  let user;
  try {
    user = await queryOne(
      'SELECT id_usuario, email, "Password", activo, id_rol FROM public.usuarios WHERE LOWER(email) = $1 LIMIT 1',
      [emailLower]
    );
  } catch (dbErr) {
    console.error('[Auth] Error consultando usuario:', dbErr.message);
    return res.status(500).json({
      success: false,
      data: null,
      error: 'Error en la base de datos',
      timestamp: new Date().toISOString(),
    });
  }

  // Verificar contraseña con bcrypt (y tiempo constante aunque el usuario no exista)
  const { valid: passwordMatch, needsRehash } = await verifyPassword(
    password,
    user?.Password ?? null
  );

  if (!user || !passwordMatch) {
    return res.status(401).json({
      success: false,
      data: null,
      error: 'Email o contraseña inválidos',
      timestamp: new Date().toISOString(),
    });
  }

  if (!user.activo) {
    return res.status(401).json({
      success: false,
      data: null,
      error: 'Usuario inactivo',
      timestamp: new Date().toISOString(),
    });
  }

  // Si la contraseña heredada estaba en texto plano o con menor costo, actualizarla a bcrypt
  if (needsRehash) {
    const upgradedHash = await hashPassword(password, { skipMinLength: true });
    await query(
      'UPDATE public.usuarios SET "Password" = $1, ultimo_acceso = NOW() WHERE id_usuario = $2',
      [upgradedHash, user.id_usuario]
    );
  } else {
    await query(
      'UPDATE public.usuarios SET ultimo_acceso = NOW() WHERE id_usuario = $1',
      [user.id_usuario]
    );
  }

  // Emitir JWT firmado con expiración estricta de 60 minutos e identificador único (jti)
  const token = jwt.sign(
    {
      id_usuario: user.id_usuario,
      email: user.email,
      id_rol: user.id_rol,
      jti: crypto.randomUUID(),
    },
    JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: JWT_EXPIRES_IN,
    }
  );

  // Registrar huella SHA-256 de la sesión activa
  const sessionMeta = registerSessionToken(token, user.id_usuario);
  const expiresAt = sessionMeta?.expiresAt ?? Date.now() + SESSION_DURATION_MS;

  res.cookie('auth_token', token, getAuthCookieOptions());

  return res.json(successResponse({
    token,
    expiresAt,
    expiresIn: SESSION_DURATION_SECONDS,
    user: {
      id_usuario: user.id_usuario,
      email: user.email,
      id_rol: user.id_rol,
    },
  }));
}));

// Login para la App Móvil (Expo) por ID de empleado o código externo (sesión de 60 min)
router.post('/employee-login', loginRateLimiter, asyncHandler(async (req, res) => {
  const { identifier } = req.body || {};
  validateRequired(req.body || {}, ['identifier']);

  const cleanId = String(identifier).trim();
  const isNumeric = /^\d+$/.test(cleanId);

  const whereClause = isNumeric ? 'e.id_empleado = $1' : 'e.id_externo = $1';
  const param = isNumeric ? Number(cleanId) : cleanId;

  const empleado = await queryOne(
    `SELECT
       e.id_empleado,
       e.nombre,
       e.apellido_paterno,
       e.apellido_materno,
       e.id_externo,
       e.qr_code,
       e."Is_active",
       r.nombre AS rol_nombre,
       p.id_planta AS p_id_planta,
       p.nombre_planta AS p_nombre_planta,
       p.nombre AS p_nombre,
       p.latitud AS p_latitud,
       p.longitud AS p_longitud,
       p.radio_metros AS p_radio_metros
     FROM public.empleados e
     LEFT JOIN public.roles r ON r.id_rol = e.id_rol
     LEFT JOIN public.plantas p ON p.id_planta = e.id_planta_destino
     WHERE ${whereClause}
     LIMIT 1`,
    [param]
  );

  if (!empleado) {
    return res.status(404).json({
      success: false,
      error: 'Empleado no encontrado. Verifica tu ID de empleado o código externo.',
    });
  }

  if (empleado.Is_active !== 'Activo') {
    return res.status(403).json({
      success: false,
      error: 'El empleado no se encuentra activo.',
    });
  }

  // Asegurar que tenga un QR válido del día actual
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  let currentQr = empleado.qr_code;
  if (!currentQr || !currentQr.endsWith(today)) {
    const renewed = await renewEmployeeQr(empleado.id_empleado);
    if (renewed?.qr_code) currentQr = renewed.qr_code;
  }

  const qrImage = currentQr ? await QRCode.toDataURL(currentQr, { width: 512, margin: 2 }) : null;
  const fullName = [empleado.nombre, empleado.apellido_paterno, empleado.apellido_materno].filter(Boolean).join(' ');
  const roleName = empleado.rol_nombre || 'Empleado';
  const plantName = empleado.p_nombre_planta || empleado.p_nombre || 'Planta Central';

  const token = jwt.sign(
    {
      id_empleado: empleado.id_empleado,
      name: fullName,
      role: roleName,
      jti: crypto.randomUUID(),
    },
    JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: JWT_EXPIRES_IN,
    }
  );

  const sessionMeta = registerSessionToken(token, `emp:${empleado.id_empleado}`);
  const expiresAt = sessionMeta?.expiresAt ?? Date.now() + SESSION_DURATION_MS;

  return res.json(successResponse({
    token,
    expiresAt,
    expiresIn: SESSION_DURATION_SECONDS,
    employee: {
      id_empleado: empleado.id_empleado,
      id_externo: empleado.id_externo || `EMP-${empleado.id_empleado}`,
      name: fullName,
      role: roleName,
      plant: plantName,
      plant_coords: empleado.p_id_planta != null
        ? {
            lat: empleado.p_latitud,
            lng: empleado.p_longitud,
            radius: empleado.p_radio_metros || 150,
          }
        : null,
      qr_code: currentQr,
      qr_image: qrImage,
    },
  }));
}));

router.get('/session', authenticateJWT, asyncHandler(async (req, res) => {
  if (req.user?.id_usuario) {
    const dbUser = await queryOne(
      'SELECT id_usuario, email, id_rol, activo FROM public.usuarios WHERE id_usuario = $1 LIMIT 1',
      [req.user.id_usuario]
    );

    if (!dbUser || !dbUser.activo) {
      revokeSessionToken(req.authToken, req.user.exp);
      res.clearCookie('auth_token', getClearCookieOptions());
      return res.status(401).json({
        success: false,
        data: null,
        error: 'Sesión inválida o usuario inactivo',
        code: 'USER_INACTIVE',
        timestamp: new Date().toISOString(),
      });
    }

    const expiresAt = req.user.exp ? req.user.exp * 1000 : Date.now() + SESSION_DURATION_MS;
    const remainingSeconds = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));

    return res.json(successResponse({
      user: {
        id_usuario: dbUser.id_usuario,
        email: dbUser.email,
        id_rol: dbUser.id_rol,
      },
      expiresAt,
      remainingSeconds,
    }));
  }

  const expiresAt = req.user?.exp ? req.user.exp * 1000 : Date.now() + SESSION_DURATION_MS;
  const remainingSeconds = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));

  return res.json(successResponse({
    user: {
      id_usuario: req.user.id_usuario,
      email: req.user.email,
      id_rol: req.user.id_rol,
    },
    expiresAt,
    remainingSeconds,
  }));
}));

router.post('/logout', asyncHandler(async (req, res) => {
  const token = getAuthToken(req);
  if (token) {
    const decoded = jwt.decode(token);
    revokeSessionToken(token, decoded?.exp ?? null);
  }

  res.clearCookie('auth_token', getClearCookieOptions());

  return res.json(successResponse({
    message: 'Sesión cerrada correctamente',
  }));
}));

export default router;
