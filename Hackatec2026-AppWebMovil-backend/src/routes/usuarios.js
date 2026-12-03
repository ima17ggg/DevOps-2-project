import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, validateEmail, successResponse } from '../utils/validation.js';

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

// GET all users
router.get('/', asyncHandler(async (req, res) => {
  const data = await query(
    'SELECT id_usuario, email, created_at, id_rol, activo, ultimo_acceso FROM public.usuarios ORDER BY created_at DESC LIMIT 100'
  );
  res.json(successResponse(data));
}));

// GET user by ID
router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne(
    'SELECT id_usuario, email, created_at, id_rol, activo, ultimo_acceso FROM public.usuarios WHERE id_usuario = $1',
    [req.params.id]
  );
  if (!data) throw notFoundError('Usuario no encontrado');
  res.json(successResponse(data));
}));

// CREATE user
router.post('/', asyncHandler(async (req, res) => {
  const payload = normalizeUserPayload(req.body);
  validateRequired(payload, ['email', 'id_rol']);
  validateEmail(payload.email);

  const data = await insertRow('usuarios', payload, ALLOWED_COLS);
  const { Password: _pwd, ...safeUser } = data || {};
  res.status(201).json(successResponse(safeUser));
}));

// UPDATE user
router.put('/:id', asyncHandler(async (req, res) => {
  const payload = normalizeUserPayload(req.body);
  const data = await updateRow('usuarios', 'id_usuario', req.params.id, payload, ALLOWED_COLS);
  if (!data) throw notFoundError('Usuario no encontrado');
  const { Password: _pwd, ...safeUser } = data;
  res.json(successResponse(safeUser));
}));

// DELETE user
router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.usuarios WHERE id_usuario = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
