import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();
const ALLOWED_COLS = ['id_asistencia', 'descripcion', 'inicio', 'fin', 'comentarios', 'created_at'];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.actividades ORDER BY id_actividad DESC LIMIT 100');
  res.json(successResponse(data));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.actividades WHERE id_actividad = $1', [req.params.id]);
  if (!data) throw notFoundError('Actividad no encontrada');
  res.json(successResponse(data));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['id_asistencia', 'descripcion']);
  const data = await insertRow('actividades', req.body, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('actividades', 'id_actividad', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Actividad no encontrada');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.actividades WHERE id_actividad = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
