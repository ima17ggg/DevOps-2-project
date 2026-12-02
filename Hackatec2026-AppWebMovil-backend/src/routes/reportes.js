import express from 'express';
import { supabase } from '../utils/supabase.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';
import {
  ABSENCE_CAUSES,
  encodeIncidentDescription,
  parseIncidentRecord,
} from '../utils/incidenciaMeta.js';

const router = express.Router();

const DEFAULT_LIMIT = 500;
const ALLOWED_STATUS_UPDATES = new Set([
  'Pendiente',
  'Aprobada',
  'Rechazada',
  'Justificada',
  'Injustificada',
  'Resuelta',
  'Cerrada',
]);

function getTodayMx() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
}

function parseLimit(value) {
  const limit = Number(value || DEFAULT_LIMIT);
  if (!Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), 1000);
}

function getRecordDate(record) {
  return (
    record.fecha_ausencia ||
    record.fecha_reporte ||
    record.fecha ||
    record.created_at ||
    record.updated_at ||
    null
  );
}

function toDateOnly(rawDate) {
  if (!rawDate) return null;
  return String(rawDate).slice(0, 10);
}

function isWithinDateRange(record, startDate, endDate) {
  const date = toDateOnly(getRecordDate(record));
  if (!date) return true;
  if (startDate && date < startDate) return false;
  if (endDate && date > endDate) return false;
  return true;
}

function normalizeStatus(value) {
  const status = String(value || '').trim().toLowerCase();
  if (!status) return 'sin estado';
  return status;
}

function isOpenIncident(incident) {
  const status = normalizeStatus(incident.estado || incident.estatus || incident.status);
  return [
    'abierta',
    'abierto',
    'pendiente',
    'injustificada',
    'critica',
    'crítica',
    'open',
    'pending',
  ].some((item) => status.includes(item));
}

function isCriticalIncident(incident) {
  const fields = [
    incident.prioridad,
    incident.severidad,
    incident.estado,
    incident.estatus,
    incident.tipo,
  ].map((value) => String(value || '').toLowerCase());

  return fields.some(
    (value) =>
      value.includes('crit') ||
      value.includes('alta') ||
      value.includes('grave') ||
      value.includes('injustificada')
  );
}

function indexBy(items, key) {
  return new Map((items || []).map((item) => [item[key], item]));
}

function fullName(employee) {
  return (
    [employee?.nombre, employee?.apellido_paterno, employee?.apellido_materno]
      .filter(Boolean)
      .join(' ') || 'Empleado no especificado'
  );
}

function computeWorkedHours(attendance) {
  const explicit = Number(attendance.horas_trabajadas);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Number(explicit.toFixed(2));
  }
  if (attendance.hora_entrada && attendance.hora_salida) {
    const diffHours =
      (new Date(attendance.hora_salida).getTime() -
        new Date(attendance.hora_entrada).getTime()) /
      3600000;
    if (Number.isFinite(diffHours) && diffHours >= 0) {
      return Number(diffHours.toFixed(2));
    }
  }
  return 0;
}

function buildTrend(records) {
  const buckets = new Map();

  for (const record of records) {
    const date = toDateOnly(getRecordDate(record));
    if (!date) continue;
    buckets.set(date, (buckets.get(date) || 0) + 1);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, total]) => ({ date, total }));
}

function buildCauseSummary(incidents) {
  const counts = new Map();

  for (const item of incidents) {
    if (item.categoria !== 'falta_turno' && item.categoria !== 'solicitud_ausencia') {
      continue;
    }
    const cause = item.causa || 'Sin especificar';
    counts.set(cause, (counts.get(cause) || 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([causa, total]) => ({ causa, total }));
}

function buildAttendanceChart({
  attendances,
  incidents,
  activeEmployeeIds,
  startDate,
  endDate,
  today,
}) {
  const dateSet = new Set();

  for (const att of attendances) {
    const d = toDateOnly(att.fecha || att.hora_entrada || att.created_at);
    if (d) dateSet.add(d);
  }

  for (const inc of incidents) {
    if (inc.categoria === 'falta_turno' || inc.categoria === 'solicitud_ausencia') {
      const d = toDateOnly(inc.fecha_ausencia || inc.fecha);
      if (d) dateSet.add(d);
    }
  }

  if ((!startDate || today >= startDate) && (!endDate || today <= endDate)) {
    dateSet.add(today);
  }

  const sortedDates = [...dateSet].sort((a, b) => a.localeCompare(b));
  const totalActivos = activeEmployeeIds.size;

  return sortedDates.map((date) => {
    const presentSet = new Set();
    const reportedAbsentSet = new Set();
    const approvedPermitSet = new Set();

    for (const att of attendances) {
      const d = toDateOnly(att.fecha || att.hora_entrada || att.created_at);
      if (d !== date) continue;
      if (att.hora_entrada && att.id_empleado != null) {
        presentSet.add(Number(att.id_empleado));
      } else if (att.id_empleado != null) {
        reportedAbsentSet.add(Number(att.id_empleado));
      }
    }

    for (const inc of incidents) {
      const d = toDateOnly(inc.fecha_ausencia || inc.fecha);
      if (d !== date || inc.id_empleado == null) continue;
      const empId = Number(inc.id_empleado);
      if (presentSet.has(empId)) continue;

      if (inc.categoria === 'falta_turno') {
        reportedAbsentSet.add(empId);
      } else if (
        inc.categoria === 'solicitud_ausencia' &&
        String(inc.estado).toLowerCase() !== 'rechazada'
      ) {
        reportedAbsentSet.add(empId);
        if (String(inc.estado).toLowerCase() === 'aprobada') {
          approvedPermitSet.add(empId);
        }
      }
    }

    const vinieron = presentSet.size;
    const faltaron =
      date > today
        ? reportedAbsentSet.size
        : Math.max(totalActivos - vinieron, reportedAbsentSet.size);

    return {
      date,
      vinieron,
      faltaron,
      faltas_reportadas: reportedAbsentSet.size,
      permisos_aprobados: approvedPermitSet.size,
      total_activos: totalActivos,
    };
  });
}

function formatIncidentForOutput(rawIncident, employeeById, plantById) {
  const parsed = parseIncidentRecord(rawIncident);
  const { _meta, ...cleanParsed } = parsed;
  const employee = employeeById.get(Number(cleanParsed.id_empleado));
  const plant = plantById.get(cleanParsed.id_planta || employee?.id_planta_destino);

  return {
    ...cleanParsed,
    folio: cleanParsed.folio || `INC-${cleanParsed.id_incidencia ?? 'S/N'}`,
    fecha: cleanParsed.fecha_ausencia || getRecordDate(cleanParsed),
    empleado: fullName(employee),
    id_externo: employee?.id_externo || (cleanParsed.id_empleado ? `EMP-${cleanParsed.id_empleado}` : ''),
    rol: employee?.roles?.nombre || 'Empleado',
    ubicacion: plant?.nombre_planta || plant?.nombre || plant?.ubicacion || 'Sin ubicación',
    prioridad:
      cleanParsed.prioridad || (isCriticalIncident(cleanParsed) ? 'Alta' : 'Normal'),
  };
}

async function loadReportData({ startDate, endDate, limit }) {
  const today = getTodayMx();

  const [
    { data: incidencias, error: incidenciasError },
    { data: asistencias, error: asistenciasError },
    { data: empleados, error: empleadosError },
    { data: plantas, error: plantasError },
  ] = await Promise.all([
    supabase
      .from('incidencias')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase
      .from('asistencias')
      .select('*')
      .order('fecha', { ascending: false })
      .limit(limit),
    supabase
      .from('empleados')
      .select(
        'id_empleado, nombre, apellido_paterno, apellido_materno, id_externo, id_planta_destino, "Is_active", roles ( nombre )'
      )
      .limit(1000),
    supabase
      .from('plantas')
      .select('id_planta, nombre_planta, nombre, ubicacion')
      .limit(1000),
  ]);

  if (incidenciasError) throw incidenciasError;
  if (asistenciasError) throw asistenciasError;
  if (empleadosError) throw empleadosError;
  if (plantasError) throw plantasError;

  const employeeById = indexBy(empleados, 'id_empleado');
  const plantById = indexBy(plantas, 'id_planta');

  const activeEmployees = (empleados || [])
    .filter((emp) => (emp.Is_active ?? 'Activo') === 'Activo')
    .map((emp) => {
      const plant = plantById.get(emp.id_planta_destino);
      return {
        id_empleado: emp.id_empleado,
        id_externo: emp.id_externo || `EMP-${emp.id_empleado}`,
        nombre_completo: fullName(emp),
        rol: emp.roles?.nombre || 'Empleado',
        id_planta_destino: emp.id_planta_destino,
        ubicacion: plant?.nombre_planta || plant?.nombre || 'Planta Central',
      };
    })
    .sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'));

  const activeEmployeeIds = new Set(activeEmployees.map((emp) => Number(emp.id_empleado)));

  const allFormattedIncidents = (incidencias || []).map((inc) =>
    formatIncidentForOutput(inc, employeeById, plantById)
  );

  const filteredIncidents = allFormattedIncidents.filter((incident) =>
    isWithinDateRange(incident, startDate, endDate)
  );

  const solicitudesAusencia = filteredIncidents
    .filter((inc) => inc.categoria === 'solicitud_ausencia')
    .sort((a, b) => {
      const aPend = String(a.estado).toLowerCase() === 'pendiente' ? 0 : 1;
      const bPend = String(b.estado).toLowerCase() === 'pendiente' ? 0 : 1;
      if (aPend !== bPend) return aPend - bPend;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });

  const filteredAttendance = (asistencias || [])
    .filter((attendance) => isWithinDateRange(attendance, startDate, endDate))
    .map((attendance) => {
      const employee = employeeById.get(Number(attendance.id_empleado));
      const plant = plantById.get(attendance.id_planta || employee?.id_planta_destino);
      const horasCalculadas = computeWorkedHours(attendance);
      const estatusTurno =
        attendance.hora_entrada && attendance.hora_salida
          ? 'Salida registrada'
          : attendance.hora_entrada
          ? 'En turno (sin salida)'
          : 'Ausente';

      return {
        ...attendance,
        empleado: fullName(employee),
        id_externo:
          employee?.id_externo ||
          (attendance.id_empleado ? `EMP-${attendance.id_empleado}` : ''),
        rol: employee?.roles?.nombre || 'Empleado',
        ubicacion: plant?.nombre_planta || plant?.nombre || plant?.ubicacion || 'Sin ubicación',
        horas_trabajadas: horasCalculadas,
        estatus_turno: estatusTurno,
      };
    })
    .sort((a, b) => {
      const dateCmp = String(b.fecha || '').localeCompare(String(a.fecha || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.hora_entrada || '').localeCompare(String(a.hora_entrada || ''));
    });

  // Empleados activos que no han registrado entrada hoy
  const presentTodayIds = new Set(
    (asistencias || [])
      .filter((att) => toDateOnly(att.fecha) === today && att.hora_entrada)
      .map((att) => Number(att.id_empleado))
  );

  const todayReportsByEmp = new Map();
  for (const inc of allFormattedIncidents) {
    if (
      toDateOnly(inc.fecha_ausencia || inc.fecha) === today &&
      (inc.categoria === 'falta_turno' || inc.categoria === 'solicitud_ausencia') &&
      !todayReportsByEmp.has(Number(inc.id_empleado))
    ) {
      todayReportsByEmp.set(Number(inc.id_empleado), {
        id_incidencia: inc.id_incidencia,
        folio: inc.folio,
        categoria: inc.categoria,
        estado: inc.estado,
        causa: inc.causa,
      });
    }
  }

  const ausentesHoy = activeEmployees
    .filter((emp) => !presentTodayIds.has(Number(emp.id_empleado)))
    .map((emp) => ({
      ...emp,
      reporte_hoy: todayReportsByEmp.get(Number(emp.id_empleado)) || null,
    }));

  const graficaAsistencia = buildAttendanceChart({
    attendances: filteredAttendance,
    incidents: filteredIncidents,
    activeEmployeeIds,
    startDate,
    endDate,
    today,
  });

  const attendanceWithEntry = filteredAttendance.filter((item) => item.hora_entrada);
  const completedAttendance = filteredAttendance.filter(
    (item) => item.hora_entrada && item.hora_salida
  );
  const totalWorkedHours = filteredAttendance.reduce(
    (sum, item) => sum + Number(item.horas_trabajadas || 0),
    0
  );
  const faltasReportadasCount = filteredIncidents.filter(
    (inc) => inc.categoria === 'falta_turno'
  ).length;
  const solicitudesPendientesCount = solicitudesAusencia.filter(
    (inc) => String(inc.estado).toLowerCase() === 'pendiente'
  ).length;
  const solicitudesAprobadasCount = solicitudesAusencia.filter(
    (inc) => String(inc.estado).toLowerCase() === 'aprobada'
  ).length;
  const totalFaltasRango = graficaAsistencia.reduce((sum, d) => sum + d.faltaron, 0);
  const totalVinieronRango = graficaAsistencia.reduce((sum, d) => sum + d.vinieron, 0);

  return {
    today,
    causas_catalogo: ABSENCE_CAUSES,
    empleados_activos: activeEmployees,
    ausentes_hoy: ausentesHoy,
    summary: {
      total_empleados_activos: activeEmployees.length,
      vinieron_hoy: presentTodayIds.size,
      faltaron_hoy: ausentesHoy.length,
      total_incidencias: filteredIncidents.length,
      faltas_reportadas: faltasReportadasCount,
      solicitudes_pendientes: solicitudesPendientesCount,
      solicitudes_aprobadas: solicitudesAprobadasCount,
      incidencias_abiertas: filteredIncidents.filter(isOpenIncident).length,
      incidencias_criticas: filteredIncidents.filter(isCriticalIncident).length,
      asistencias_registradas: filteredAttendance.length,
      asistencias_con_entrada: attendanceWithEntry.length,
      asistencias_completadas: completedAttendance.length,
      total_vinieron_rango: totalVinieronRango,
      total_faltas_rango: totalFaltasRango,
      horas_trabajadas: Number(totalWorkedHours.toFixed(2)),
      tasa_cierre_asistencia: attendanceWithEntry.length
        ? Math.round((completedAttendance.length / attendanceWithEntry.length) * 100)
        : 0,
    },
    incidencias: filteredIncidents,
    solicitudes_ausencia: solicitudesAusencia,
    asistencias: filteredAttendance,
    grafica_asistencia: graficaAsistencia,
    resumen_causas: buildCauseSummary(filteredIncidents),
    tendencia_incidencias: buildTrend(filteredIncidents),
  };
}

router.get('/', asyncHandler(async (req, res) => {
  const data = await loadReportData({
    startDate: req.query.start_date,
    endDate: req.query.end_date,
    limit: parseLimit(req.query.limit),
  });

  res.json(successResponse(data));
}));

router.get('/incidencias', asyncHandler(async (req, res) => {
  const data = await loadReportData({
    startDate: req.query.start_date,
    endDate: req.query.end_date,
    limit: parseLimit(req.query.limit),
  });

  res.json(successResponse(data.incidencias));
}));

router.get('/asistencias', asyncHandler(async (req, res) => {
  const data = await loadReportData({
    startDate: req.query.start_date,
    endDate: req.query.end_date,
    limit: parseLimit(req.query.limit),
  });

  res.json(successResponse(data.asistencias));
}));

// Historial de solicitudes de ausencia y faltas del empleado autenticado (App Móvil)
router.get('/mis-ausencias', asyncHandler(async (req, res) => {
  const employeeId = Number(req.user?.id_empleado ?? req.query.id_empleado);
  if (!Number.isFinite(employeeId) || employeeId <= 0) {
    return res.status(400).json({
      success: false,
      error: 'Se requiere id_empleado válido para consultar tus ausencias.',
    });
  }

  const { data, error } = await supabase
    .from('incidencias')
    .select('*')
    .eq('id_empleado', employeeId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw error;

  const parsed = (data || []).map((row) => {
    const item = parseIncidentRecord(row);
    const { _meta, ...cleanItem } = item;
    return {
      ...cleanItem,
      folio: `INC-${cleanItem.id_incidencia ?? 'S/N'}`,
      fecha: cleanItem.fecha_ausencia || toDateOnly(cleanItem.created_at),
    };
  });

  res.json(successResponse({
    causas_catalogo: ABSENCE_CAUSES,
    ausencias: parsed,
  }));
}));

// Solicitud de ausencia / permiso creada desde el celular por el empleado
router.post('/solicitud-ausencia', asyncHandler(async (req, res) => {
  const resolvedEmployeeId = Number(req.user?.id_empleado ?? req.body.id_empleado);
  const { fecha_ausencia, causa, motivo } = req.body;

  validateRequired(
    { id_empleado: resolvedEmployeeId || null, fecha_ausencia, causa },
    ['id_empleado', 'fecha_ausencia', 'causa']
  );

  const cleanDate = toDateOnly(fecha_ausencia);
  if (!cleanDate || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return res.status(400).json({
      success: false,
      error: 'Formato de fecha inválido. Usa YYYY-MM-DD.',
    });
  }

  // Verificar si ya existe una solicitud pendiente para la misma fecha
  const { data: existingRows, error: checkError } = await supabase
    .from('incidencias')
    .select('*')
    .eq('id_empleado', resolvedEmployeeId)
    .order('created_at', { ascending: false })
    .limit(30);

  if (checkError) throw checkError;

  const duplicatePending = (existingRows || [])
    .map(parseIncidentRecord)
    .find(
      (item) =>
        item.categoria === 'solicitud_ausencia' &&
        item.fecha_ausencia === cleanDate &&
        String(item.estado).toLowerCase() === 'pendiente'
    );

  if (duplicatePending) {
    return res.status(409).json({
      success: false,
      error: `Ya tienes una solicitud de ausencia pendiente para el día ${cleanDate}.`,
    });
  }

  const encodedDescription = encodeIncidentDescription(
    motivo || `Solicitud de ausencia por: ${causa}`,
    {
      categoria: 'solicitud_ausencia',
      estado: 'Pendiente',
      causa: String(causa).trim(),
      fecha_ausencia: cleanDate,
      origen: req.user?.id_empleado ? 'app_movil' : 'web_pc',
      prioridad: 'Normal',
    }
  );

  const { data: created, error: insertError } = await supabase
    .from('incidencias')
    .insert([
      {
        id_empleado: resolvedEmployeeId,
        tipo: 'Solicitud de Ausencia',
        descripcion: encodedDescription,
      },
    ])
    .select()
    .single();

  if (insertError) throw insertError;

  const { _meta, ...cleanCreated } = parseIncidentRecord(created);
  res.status(201).json(
    successResponse({
      ...cleanCreated,
      folio: `INC-${cleanCreated.id_incidencia}`,
      fecha: cleanCreated.fecha_ausencia,
    })
  );
}));

// Reporte de falta a turno registrado por el supervisor desde la PC
router.post('/falta', asyncHandler(async (req, res) => {
  const { id_empleado, fecha_ausencia, causa, justificada = false, descripcion = '' } = req.body;

  validateRequired({ id_empleado, fecha_ausencia, causa }, [
    'id_empleado',
    'fecha_ausencia',
    'causa',
  ]);

  const empIdNum = Number(id_empleado);
  const cleanDate = toDateOnly(fecha_ausencia) || getTodayMx();
  const isJustified = Boolean(justificada);

  const encodedDescription = encodeIncidentDescription(
    descripcion || `No se presentó a su turno. Causa: ${causa}`,
    {
      categoria: 'falta_turno',
      estado: isJustified ? 'Justificada' : 'Injustificada',
      causa: String(causa).trim(),
      fecha_ausencia: cleanDate,
      origen: 'pc_supervisor',
      prioridad: isJustified ? 'Normal' : 'Alta',
      reportado_por: req.user?.email || 'Supervisor',
    }
  );

  const { data: created, error: insertError } = await supabase
    .from('incidencias')
    .insert([
      {
        id_empleado: empIdNum,
        tipo: 'Falta a Turno',
        descripcion: encodedDescription,
      },
    ])
    .select()
    .single();

  if (insertError) throw insertError;

  const { _meta, ...cleanCreated } = parseIncidentRecord(created);
  res.status(201).json(
    successResponse({
      ...cleanCreated,
      folio: `INC-${cleanCreated.id_incidencia}`,
      fecha: cleanCreated.fecha_ausencia,
    })
  );
}));

// Aprobar o rechazar solicitud de ausencia / actualizar estado desde la PC
router.patch('/incidencias/:id/estado', asyncHandler(async (req, res) => {
  const incidentId = Number(req.params.id);
  const { estado, notas_supervisor = '' } = req.body;

  validateRequired({ estado }, ['estado']);

  if (!ALLOWED_STATUS_UPDATES.has(estado)) {
    return res.status(400).json({
      success: false,
      error: `Estado no permitido. Usa uno de: ${[...ALLOWED_STATUS_UPDATES].join(', ')}`,
    });
  }

  const { data: existing, error: fetchError } = await supabase
    .from('incidencias')
    .select('*')
    .eq('id_incidencia', incidentId)
    .maybeSingle();

  if (fetchError) throw fetchError;
  if (!existing) {
    return res.status(404).json({
      success: false,
      error: 'Reporte o solicitud no encontrada.',
    });
  }

  const parsed = parseIncidentRecord(existing);
  const nextPriority =
    estado === 'Injustificada' || estado === 'Rechazada' ? 'Alta' : 'Normal';

  const updatedDescription = encodeIncidentDescription(parsed.descripcion, {
    ...parsed._meta,
    categoria: parsed.categoria,
    causa: parsed.causa,
    fecha_ausencia: parsed.fecha_ausencia,
    estado,
    prioridad: nextPriority,
    notas_supervisor: String(notas_supervisor || '').trim(),
    resuelto_por: req.user?.email || 'Supervisor',
    resuelto_en: new Date().toISOString(),
  });

  const { data: updated, error: updateError } = await supabase
    .from('incidencias')
    .update({ descripcion: updatedDescription })
    .eq('id_incidencia', incidentId)
    .select()
    .single();

  if (updateError) throw updateError;

  const { _meta, ...cleanUpdated } = parseIncidentRecord(updated);
  res.json(
    successResponse({
      ...cleanUpdated,
      folio: `INC-${cleanUpdated.id_incidencia}`,
      fecha: cleanUpdated.fecha_ausencia,
    })
  );
}));

export default router;
