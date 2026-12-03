import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();
const ALLOWED_COLS = ['id_empleado', 'id_supervisor', 'id_planta', 'fecha_inicio', 'fecha_fin', 'activo'];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.asignaciones_empleado ORDER BY id_asignacion DESC LIMIT 100');
  res.json(successResponse(data));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.asignaciones_empleado WHERE id_asignacion = $1', [req.params.id]);
  if (!data) throw notFoundError('Asignación no encontrada');
  res.json(successResponse(data));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['id_empleado', 'id_supervisor', 'fecha_inicio']);
  const data = await insertRow('asignaciones_empleado', req.body, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('asignaciones_empleado', 'id_asignacion', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Asignación no encontrada');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.asignaciones_empleado WHERE id_asignacion = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
