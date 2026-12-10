import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, validateEmail, successResponse } from '../utils/validation.js';
import { hashPassword, revokeAllUserSessions } from '../utils/security.js';

const router = express.Router();
const ALLOWED_COLS = ['email', 'created_at', 'id_rol', 'activo', 'ultimo_acceso', 'Password'];

function normalizeUserPayload(body = {}) {
  const normalized = { ...body };
  if (normalized.email === undefined && normalized.correo !== undefined) {
    normalized.email = normalized.correo;
  }
  if (normalized.Password === undefined && normalized.password !== undefined) {
    normalized.Password = normalized.password;
  }
  return normalized;
}

// GET all users (nunca expone "Password")
router.get('/', asyncHandler(async (_req, res) => {
  const data = await query(
    'SELECT id_usuario, email, created_at, id_rol, activo, ultimo_acceso FROM public.usuarios ORDER BY created_at DESC LIMIT 100'
  );
  res.json(successResponse(data));
}));

// GET user by ID (nunca expone "Password")
router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne(
    'SELECT id_usuario, email, created_at, id_rol, activo, ultimo_acceso FROM public.usuarios WHERE id_usuario = $1',
    [req.params.id]
  );
  if (!data) throw notFoundError('Usuario no encontrado');
  res.json(successResponse(data));
}));

// CREATE user (hashea contraseña con bcrypt antes de guardar)
router.post('/', asyncHandler(async (req, res) => {
  const payload = normalizeUserPayload(req.body);
  validateRequired(payload, ['email', 'id_rol', 'Password']);

  payload.email = String(payload.email).trim().toLowerCase();
  validateEmail(payload.email);

  payload.Password = await hashPassword(String(payload.Password));

  const data = await insertRow('usuarios', payload, ALLOWED_COLS);
  const { Password: _pwd, ...safeUser } = data || {};
  res.status(201).json(successResponse(safeUser));
}));

// UPDATE user (si cambia contraseña la hashea con bcrypt y revoca sesiones previas)
router.put('/:id', asyncHandler(async (req, res) => {
  const payload = normalizeUserPayload(req.body);

  if (payload.email !== undefined) {
    payload.email = String(payload.email).trim().toLowerCase();
    validateEmail(payload.email);
  }

  let shouldRevokeSessions = false;

  if (payload.Password !== undefined) {
    if (String(payload.Password).trim() === '') {
      delete payload.Password;
    } else {
      payload.Password = await hashPassword(String(payload.Password));
      shouldRevokeSessions = true;
    }
  }

  if (payload.activo === false) {
    shouldRevokeSessions = true;
  }

  const data = await updateRow('usuarios', 'id_usuario', req.params.id, payload, ALLOWED_COLS);
  if (!data) throw notFoundError('Usuario no encontrado');

  if (shouldRevokeSessions) {
    revokeAllUserSessions(req.params.id);
  }

  const { Password: _pwd, ...safeUser } = data;
  res.json(successResponse(safeUser));
}));

// DELETE user
router.delete('/:id', asyncHandler(async (req, res) => {
  if (req.user?.id_usuario && String(req.user.id_usuario) === String(req.params.id)) {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'No puedes eliminar tu propia cuenta con sesión activa',
      timestamp: new Date().toISOString(),
    });
  }

  await query('DELETE FROM public.usuarios WHERE id_usuario = $1', [req.params.id]);
  revokeAllUserSessions(req.params.id);
  res.json(successResponse({ deleted: true }));
}));

export default router;
