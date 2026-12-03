import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();
const ALLOWED_COLS = [
  'id_empleado',
  'id_planta',
  'fecha',
  'hora_entrada',
  'hora_salida',
  'lon_salida',
  'qr_validado',
  'horas_trabajadas',
  'estatus',
  'created_at',
];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.asistencias ORDER BY id_asistencia DESC LIMIT 100');
  res.json(successResponse(data));
}));

router.get('/employee/:employeeId/today', asyncHandler(async (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const data = await queryOne(
    'SELECT * FROM public.asistencias WHERE id_empleado = $1 AND fecha = $2 ORDER BY id_asistencia DESC LIMIT 1',
    [req.params.employeeId, today]
  );
  res.json(successResponse(data || null));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.asistencias WHERE id_asistencia = $1', [req.params.id]);
  if (!data) throw notFoundError('Asistencia no encontrada');
  res.json(successResponse(data));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['id_empleado', 'fecha']);
  const data = await insertRow('asistencias', req.body, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('asistencias', 'id_asistencia', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Asistencia no encontrada');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.asistencias WHERE id_asistencia = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
