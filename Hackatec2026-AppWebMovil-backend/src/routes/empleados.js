import express from 'express';
import crypto from 'crypto';
import QRCode from 'qrcode';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';
import { renewEmployeeQr } from '../utils/qrScheduler.js';

const router = express.Router();

const ALLOWED_COLS = [
  'id_usuario',
  'nombre',
  'apellido_paterno',
  'apellido_materno',
  'telefono',
  'rfc',
  'fecha_ingreso',
  'foto_perfil',
  'id_externo',
  'created_at',
  'Is_active',
  'id_rol',
  'id_planta_destino',
  'qr_code',
];

router.get('/', asyncHandler(async (req, res) => {
  const empleados = await query(
    `SELECT
       e.id_empleado,
       e.nombre,
       e.apellido_paterno,
       e.apellido_materno,
       e.id_externo,
       e."Is_active",
       r.nombre AS rol_nombre,
       p.id_planta AS p_id_planta,
       p.nombre_planta AS p_nombre_planta,
       p.nombre AS p_nombre,
       p.latitud AS p_latitud,
       p.longitud AS p_longitud
     FROM public.empleados e
     LEFT JOIN public.roles r ON r.id_rol = e.id_rol
     LEFT JOIN public.plantas p ON p.id_planta = e.id_planta_destino
     ORDER BY e.id_empleado ASC
     LIMIT 100`
  );

  const today = new Date().toISOString().slice(0, 10);
  const asistenciasHoy = await query(
    'SELECT id_empleado, hora_entrada, hora_salida, qr_validado FROM public.asistencias WHERE fecha = $1',
    [today]
  );

  const asistenciaPorEmpleado = new Map(asistenciasHoy.map((a) => [a.id_empleado, a]));

  const result = empleados.map((emp) => {
    const asistencia = asistenciaPorEmpleado.get(emp.id_empleado);
    const arrived = Boolean(asistencia?.hora_entrada);
    const plantName = emp.p_nombre_planta || emp.p_nombre;

    return {
      id: emp.id_externo || `EMP-${emp.id_empleado}`,
      id_empleado: emp.id_empleado,
      name: [emp.nombre, emp.apellido_paterno, emp.apellido_materno].filter(Boolean).join(' '),
      role: emp.rol_nombre || 'Sin rol asignado',
      plant: plantName || 'Sin planta asignada',
      status: arrived && !asistencia.hora_salida ? 'On Shift' : 'Off Shift',
      checkIn: asistencia?.hora_entrada
        ? new Date(asistencia.hora_entrada).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
        : 'N/A',
      checkInRaw: asistencia?.hora_entrada || null,
      on_site: arrived && !asistencia?.hora_salida,
      location: emp.p_id_planta != null && emp.p_latitud != null && emp.p_longitud != null
        ? { lat: emp.p_latitud, lng: emp.p_longitud, plant_id: emp.p_id_planta, plant_name: plantName }
        : null,
    };
  });

  res.json(successResponse(result));
}));

// GET /api/empleados/:id — detalle completo de un empleado
router.get('/:id', asyncHandler(async (req, res) => {
  const empleado = await queryOne(
    `SELECT
       e.id_empleado,
       e.nombre,
       e.apellido_paterno,
       e.apellido_materno,
       e.telefono,
       e.rfc,
       e.fecha_ingreso,
       e.id_externo,
       e."Is_active",
       e.id_rol,
       e.id_planta_destino,
       r.nombre AS rol_nombre,
       p.id_planta AS p_id_planta,
       p.nombre_planta AS p_nombre_planta,
       p.nombre AS p_nombre,
       p.latitud AS p_latitud,
       p.longitud AS p_longitud
     FROM public.empleados e
     LEFT JOIN public.roles r ON r.id_rol = e.id_rol
     LEFT JOIN public.plantas p ON p.id_planta = e.id_planta_destino
     WHERE e.id_empleado = $1
     LIMIT 1`,
    [req.params.id]
  );

  if (!empleado) {
    return res.status(404).json({ success: false, error: 'Empleado no encontrado' });
  }

  const today = new Date().toISOString().slice(0, 10);
  const asistenciaHoy = await queryOne(
    `SELECT hora_entrada, hora_salida, qr_validado
     FROM public.asistencias
     WHERE id_empleado = $1 AND fecha = $2
     ORDER BY id_asistencia DESC
     LIMIT 1`,
    [req.params.id, today]
  );

  const arrived = Boolean(asistenciaHoy?.hora_entrada);
  const plantName = empleado.p_nombre_planta || empleado.p_nombre;

  res.json(successResponse({
    id: empleado.id_externo || `EMP-${empleado.id_empleado}`,
    id_empleado: empleado.id_empleado,
    nombre: empleado.nombre,
    apellido_paterno: empleado.apellido_paterno,
    apellido_materno: empleado.apellido_materno,
    name: [empleado.nombre, empleado.apellido_paterno, empleado.apellido_materno].filter(Boolean).join(' '),
    telefono: empleado.telefono,
    rfc: empleado.rfc,
    fecha_ingreso: empleado.fecha_ingreso,
    id_rol: empleado.id_rol,
    id_planta_destino: empleado.id_planta_destino,
    Is_active: empleado.Is_active,
    role: empleado.rol_nombre || 'Sin rol asignado',
    plant: plantName || 'Sin planta asignada',
    status: arrived && !asistenciaHoy?.hora_salida ? 'On Shift' : 'Off Shift',
    checkIn: asistenciaHoy?.hora_entrada
      ? new Date(asistenciaHoy.hora_entrada).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
      : 'N/A',
    location: empleado.p_id_planta != null && empleado.p_latitud != null && empleado.p_longitud != null
      ? { lat: empleado.p_latitud, lng: empleado.p_longitud, plant_id: empleado.p_id_planta, plant_name: plantName }
      : null,
  }));
}));

router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['nombre', 'rfc']);

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const qr_code = `EMP-${crypto.randomUUID()}-${today}`;
  const payload = {
    ...req.body,
    fecha_ingreso: req.body.fecha_ingreso || today,
    qr_code,
  };

  const data = await insertRow('empleados', payload, ALLOWED_COLS);
  const qrImage = await QRCode.toDataURL(qr_code);

  res.status(201).json(successResponse({ ...data, qr_image: qrImage }));
}));

router.get('/:id/qr', asyncHandler(async (req, res) => {
  const empleado = await queryOne(
    'SELECT id_empleado, qr_code FROM public.empleados WHERE id_empleado = $1',
    [req.params.id]
  );

  if (!empleado) return res.status(404).json({ success: false, error: 'Empleado no encontrado' });

  let currentQr = empleado.qr_code;
  if (!currentQr) {
    const renewed = await renewEmployeeQr(empleado.id_empleado);
    currentQr = renewed?.qr_code;
  }

  const qrImage = currentQr ? await QRCode.toDataURL(currentQr) : null;
  res.json(successResponse({ qr_code: currentQr, qr_image: qrImage }));
}));

router.post('/:id/qr/regenerar', asyncHandler(async (req, res) => {
  const emp = await queryOne(
    'SELECT id_empleado, "Is_active" FROM public.empleados WHERE id_empleado = $1',
    [req.params.id]
  );

  if (!emp) {
    return res.status(404).json({ success: false, error: 'Empleado no encontrado' });
  }
  if (emp.Is_active !== 'Activo') {
    return res.status(403).json({
      success: false,
      error: 'El empleado no está activo (estado: Baja). Cámbialo a "Activo" para que su QR funcione al escanear.',
    });
  }

  const empleado = await renewEmployeeQr(emp.id_empleado);
  if (!empleado) {
    return res.status(500).json({ success: false, error: 'No se pudo actualizar el QR' });
  }

  const qr_image = await QRCode.toDataURL(empleado.qr_code, {
    width: 512,
    margin: 2,
    errorCorrectionLevel: 'M',
  });

  res.json(successResponse({ qr_code: empleado.qr_code, qr_image, regenerated_at: new Date().toISOString() }));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('empleados', 'id_empleado', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Empleado no encontrado');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.empleados WHERE id_empleado = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
