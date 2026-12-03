import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();
const ALLOWED_COLS = ['id_planta', 'codigo', 'activo', 'created_at'];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.codigos_qr ORDER BY id_qr DESC LIMIT 100');
  res.json(successResponse(data));
}));

router.get('/validate/:code', asyncHandler(async (req, res) => {
  const data = await queryOne(
    'SELECT * FROM public.codigos_qr WHERE codigo = $1 AND activo = true LIMIT 1',
    [req.params.code]
  );

  res.json(successResponse({
    valid: !!data,
    data,
  }));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.codigos_qr WHERE id_qr = $1', [req.params.id]);
  if (!data) throw notFoundError('Código QR no encontrado');
  res.json(successResponse(data));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['id_planta', 'codigo']);
  const data = await insertRow('codigos_qr', req.body, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('codigos_qr', 'id_qr', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Código QR no encontrado');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.codigos_qr WHERE id_qr = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
