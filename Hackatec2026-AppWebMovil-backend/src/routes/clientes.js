import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();
const ALLOWED_COLS = ['nombre_empresa', 'telefono', 'correo', 'activo'];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.clientes ORDER BY id_cliente ASC LIMIT 100');
  res.json(successResponse(data));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.clientes WHERE id_cliente = $1', [req.params.id]);
  if (!data) throw notFoundError('Cliente no encontrado');
  res.json(successResponse(data));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['nombre_empresa']);
  const data = await insertRow('clientes', req.body, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('clientes', 'id_cliente', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Cliente no encontrado');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.clientes WHERE id_cliente = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
