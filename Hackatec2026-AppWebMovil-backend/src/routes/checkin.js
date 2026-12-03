import express from 'express';
import { queryOne } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';

const router = express.Router();

// Identifica al dueño de un QR (paso de escaneo) — valida que el QR sea del día actual
router.get('/scan/:code', asyncHandler(async (req, res) => {
  const code = req.params.code;

  // Validar que el QR contiene la fecha de hoy (formato: EMP-{uuid}-YYYY-MM-DD)
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const qrDateMatch = code.match(/(\d{4}-\d{2}-\d{2})$/);

  if (!qrDateMatch || qrDateMatch[1] !== today) {
    return res.status(410).json({ success: false, error: 'QR expirado. Se requiere el código del día actual.' });
  }

  const empleado = await queryOne(
    `SELECT
       e.id_empleado,
       e.nombre,
       e.apellido_paterno,
       e.apellido_materno,
       e.id_externo,
       r.nombre AS rol_nombre,
       p.id_planta AS p_id_planta,
       p.nombre_planta AS p_nombre_planta,
       p.nombre AS p_nombre
     FROM public.empleados e
     LEFT JOIN public.roles r ON r.id_rol = e.id_rol
     LEFT JOIN public.plantas p ON p.id_planta = e.id_planta_destino
     WHERE e.qr_code = $1 AND e."Is_active" = 'Activo'
     LIMIT 1`,
    [code]
  );

  if (!empleado) return res.status(404).json({ success: false, error: 'QR no reconocido' });

  res.json(successResponse({
    id: empleado.id_externo || `EMP-${empleado.id_empleado}`,
    id_empleado: empleado.id_empleado,
    name: [empleado.nombre, empleado.apellido_paterno, empleado.apellido_materno].filter(Boolean).join(' '),
    role: empleado.rol_nombre || 'Sin rol asignado',
    plant: empleado.p_nombre_planta || empleado.p_nombre || 'Sin planta asignada',
  }));
}));

// Registra entrada o salida y calcula horas trabajadas
router.post('/registrar', asyncHandler(async (req, res) => {
  const { id_empleado } = req.body;
  validateRequired(req.body, ['id_empleado']);

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const nowIso = new Date().toISOString();

  const empRow = await queryOne(
    'SELECT id_planta_destino FROM public.empleados WHERE id_empleado = $1',
    [id_empleado]
  );

  const asistencia = await queryOne(
    'SELECT * FROM public.asistencias WHERE id_empleado = $1 AND fecha = $2 ORDER BY id_asistencia DESC LIMIT 1',
    [id_empleado, today]
  );

  if (!asistencia) {
    const data = await queryOne(
      `INSERT INTO public.asistencias
         (id_empleado, id_planta, fecha, hora_entrada, qr_validado, estatus)
       VALUES ($1, $2, $3, $4, true, 'abierto')
       RETURNING *`,
      [id_empleado, empRow?.id_planta_destino ?? null, today, nowIso]
    );
    return res.json(successResponse({ tipo: 'entrada', asistencia: data }));
  }

  if (asistencia.hora_entrada && !asistencia.hora_salida) {
    const horas = Number(((new Date(nowIso) - new Date(asistencia.hora_entrada)) / 3600000).toFixed(2));
    const data = await queryOne(
      `UPDATE public.asistencias
       SET hora_salida = $1, horas_trabajadas = $2, estatus = 'cerrado'
       WHERE id_asistencia = $3
       RETURNING *`,
      [nowIso, horas, asistencia.id_asistencia]
    );

    return res.json(successResponse({ tipo: 'salida', asistencia: data, horas_trabajadas: horas }));
  }

  return res.status(409).json({ success: false, error: 'Ya se registró entrada y salida hoy para este empleado' });
}));

export default router;
