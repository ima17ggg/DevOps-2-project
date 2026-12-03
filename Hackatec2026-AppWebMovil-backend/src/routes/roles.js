import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();
const ALLOWED_COLS = ['nombre', 'descripcion'];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.roles ORDER BY id_rol ASC LIMIT 100');
  res.json(successResponse(data));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.roles WHERE id_rol = $1', [req.params.id]);
  if (!data) throw notFoundError('Rol no encontrado');
  res.json(successResponse(data));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['nombre']);
  const data = await insertRow('roles', req.body, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('roles', 'id_rol', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Rol no encontrado');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.roles WHERE id_rol = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
