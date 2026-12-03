import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';
import { parseIncidentRecord } from '../utils/incidenciaMeta.js';

const router = express.Router();
const ALLOWED_COLS = ['id_empleado', 'id_asistencia', 'tipo', 'descripcion', 'created_at'];

function cleanRow(row) {
  if (!row) return row;
  const { _meta, ...clean } = parseIncidentRecord(row);
  return clean;
}

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.incidencias ORDER BY created_at DESC LIMIT 100');
  res.json(successResponse((data || []).map(cleanRow)));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.incidencias WHERE id_incidencia = $1', [req.params.id]);
  if (!data) throw notFoundError('Incidencia no encontrada');
  res.json(successResponse(cleanRow(data)));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['id_empleado', 'tipo']);
  const data = await insertRow('incidencias', req.body, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('incidencias', 'id_incidencia', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Incidencia no encontrada');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.incidencias WHERE id_incidencia = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
