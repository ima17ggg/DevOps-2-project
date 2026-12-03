import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();
const ALLOWED_COLS = [
  'nombre',
  'ubicacion',
  'activa',
  'created_at',
  'id_cliente',
  'nombre_planta',
  'latitud',
  'longitud',
  'radio_metros',
];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query(
    `SELECT id_planta, nombre, nombre_planta, ubicacion, latitud, longitud, radio_metros, activa, id_cliente
     FROM public.plantas
     ORDER BY id_planta ASC
     LIMIT 100`
  );
  res.json(successResponse(data));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.plantas WHERE id_planta = $1', [req.params.id]);
  if (!data) throw notFoundError('Planta no encontrada');
  res.json(successResponse(data));
}));

router.post('/', asyncHandler(async (req, res) => {
  const nombrePlanta = req.body.nombre_planta || req.body.nombre;
  validateRequired({ ...req.body, nombre_planta: nombrePlanta }, ['nombre_planta', 'id_cliente']);

  const payload = {
    ...req.body,
    nombre: req.body.nombre || nombrePlanta,
    nombre_planta: nombrePlanta,
  };

  const data = await insertRow('plantas', payload, ALLOWED_COLS);
  res.status(201).json(successResponse(data));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('plantas', 'id_planta', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Planta no encontrada');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.plantas WHERE id_planta = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
