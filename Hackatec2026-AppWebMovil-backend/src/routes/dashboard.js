import express from 'express';
import { query, queryOne } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { successResponse } from '../utils/validation.js';

const router = express.Router();

// Get employees assigned to a supervisor
router.get('/supervisor/:supervisorId/employees', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT
       a.fecha_inicio,
       e.id_empleado,
       e.nombre,
       e.apellido_paterno,
       e.apellido_materno,
       e.rfc,
       e.telefono,
       e.foto_perfil
     FROM public.asignaciones_empleado a
     INNER JOIN public.empleados e ON e.id_empleado = a.id_empleado
     WHERE a.id_supervisor = $1 AND a.activo = true`,
    [req.params.supervisorId]
  );

  const employees = rows.map(({ fecha_inicio, ...emp }) => ({
    ...emp,
    assigned_since: fecha_inicio,
  }));

  res.json(successResponse(employees));
}));

// Get today's attendance for supervisor's employees
router.get('/supervisor/:supervisorId/attendance/today', asyncHandler(async (req, res) => {
  const today = new Date().toISOString().split('T')[0];

  const assignments = await query(
    'SELECT id_empleado FROM public.asignaciones_empleado WHERE id_supervisor = $1 AND activo = true',
    [req.params.supervisorId]
  );

  const employeeIds = assignments.map((a) => a.id_empleado).filter((id) => id != null);

  if (employeeIds.length === 0) {
    return res.json(successResponse([]));
  }

  const rows = await query(
    `SELECT
       a.id_asistencia,
       a.fecha,
       a.hora_entrada,
       a.hora_salida,
       a.qr_validado,
       a.horas_trabajadas,
       a.estatus,
       e.nombre AS emp_nombre,
       e.apellido_paterno AS emp_apellido_paterno,
       COALESCE(p.nombre_planta, p.nombre) AS planta_nombre
     FROM public.asistencias a
     LEFT JOIN public.empleados e ON e.id_empleado = a.id_empleado
     LEFT JOIN public.plantas p ON p.id_planta = a.id_planta
     WHERE a.fecha = $1 AND a.id_empleado = ANY($2::bigint[])`,
    [today, employeeIds]
  );

  const attendance = rows.map((row) => ({
    id_asistencia: row.id_asistencia,
    fecha: row.fecha,
    hora_entrada: row.hora_entrada,
    hora_salida: row.hora_salida,
    qr_validado: row.qr_validado,
    horas_trabajadas: row.horas_trabajadas,
    estatus: row.estatus,
    empleados: row.emp_nombre ? { nombre: row.emp_nombre, apellido_paterno: row.emp_apellido_paterno } : null,
    plantas: row.planta_nombre ? { nombre_planta: row.planta_nombre } : null,
  }));

  res.json(successResponse(attendance));
}));

// Get attendance for date range
router.get('/supervisor/:supervisorId/attendance/range', asyncHandler(async (req, res) => {
  const { start_date, end_date } = req.query;

  if (!start_date || !end_date) {
    return res.status(400).json({
      success: false,
      data: null,
      error: 'start_date and end_date query parameters required',
      timestamp: new Date().toISOString(),
    });
  }

  const assignments = await query(
    'SELECT id_empleado FROM public.asignaciones_empleado WHERE id_supervisor = $1 AND activo = true',
    [req.params.supervisorId]
  );

  const employeeIds = assignments.map((a) => a.id_empleado).filter((id) => id != null);

  if (employeeIds.length === 0) {
    return res.json(successResponse([]));
  }

  const attendance = await query(
    `SELECT *
     FROM public.asistencias
     WHERE fecha >= $1 AND fecha <= $2 AND id_empleado = ANY($3::bigint[])
     ORDER BY fecha DESC`,
    [start_date, end_date, employeeIds]
  );

  res.json(successResponse(attendance));
}));

// Get total hours worked by employee
router.get('/employee/:employeeId/hours', asyncHandler(async (req, res) => {
  const data = await query(
    'SELECT horas_trabajadas, fecha FROM public.asistencias WHERE id_empleado = $1',
    [req.params.employeeId]
  );

  const totalHours = data.reduce((sum, a) => sum + (a.horas_trabajadas || 0), 0);
  const attendanceDays = data.length;

  res.json(successResponse({
    total_hours: totalHours.toFixed(2),
    attendance_days: attendanceDays,
    average_hours_per_day: attendanceDays > 0 ? (totalHours / attendanceDays).toFixed(2) : 0,
  }));
}));

// Get employee incidents
router.get('/employee/:employeeId/incidents', asyncHandler(async (req, res) => {
  const data = await query(
    'SELECT * FROM public.incidencias WHERE id_empleado = $1 ORDER BY created_at DESC',
    [req.params.employeeId]
  );

  res.json(successResponse(data));
}));

// Summary dashboard for supervisor
router.get('/supervisor/:supervisorId/summary', asyncHandler(async (req, res) => {
  const today = new Date().toISOString().split('T')[0];

  const assignments = await query(
    'SELECT id_empleado FROM public.asignaciones_empleado WHERE id_supervisor = $1 AND activo = true',
    [req.params.supervisorId]
  );

  const employeeIds = assignments.map((a) => a.id_empleado).filter((id) => id != null);

  if (employeeIds.length === 0) {
    return res.json(successResponse({
      total_employees: 0,
      present_today: 0,
      absent_today: 0,
      pending_qr_validations: 0,
    }));
  }

  const todayAttendance = await query(
    `SELECT id_empleado, estatus
     FROM public.asistencias
     WHERE fecha = $1 AND id_empleado = ANY($2::bigint[])`,
    [today, employeeIds]
  );

  const presentToday = new Set(todayAttendance.map((a) => a.id_empleado)).size;

  const pendingRow = await queryOne(
    `SELECT COUNT(*)::int AS count
     FROM public.asistencias
     WHERE fecha = $1 AND qr_validado = false AND id_empleado = ANY($2::bigint[])`,
    [today, employeeIds]
  );

  res.json(successResponse({
    total_employees: employeeIds.length,
    present_today: presentToday,
    absent_today: employeeIds.length - presentToday,
    pending_qr_validations: pendingRow ? pendingRow.count : 0,
  }));
}));

export default router;
