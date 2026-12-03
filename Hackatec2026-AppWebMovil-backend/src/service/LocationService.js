import { query, queryOne } from '../utils/db.js';

export async function saveLocation(employeeId, lat, lng, extra = {}) {
  const idStr = String(employeeId).trim();
  let empName = extra.name;
  let empRole = extra.role;
  let plantName = extra.nombre_planta;

  if (!empName || !empRole) {
    const isNumeric = /^\d+$/.test(idStr);
    const whereClause = isNumeric ? 'e.id_empleado = $1' : 'e.id_externo = $1';
    const param = isNumeric ? Number(idStr) : idStr;

    const emp = await queryOne(
      `SELECT
         e.id_empleado,
         e.id_externo,
         e.nombre,
         e.apellido_paterno,
         r.nombre AS rol_nombre,
         COALESCE(p.nombre_planta, p.nombre) AS planta_nombre
       FROM public.empleados e
       LEFT JOIN public.roles r ON r.id_rol = e.id_rol
       LEFT JOIN public.plantas p ON p.id_planta = e.id_planta_destino
       WHERE ${whereClause}
       LIMIT 1`,
      [param]
    );

    if (emp) {
      empName = empName || [emp.nombre, emp.apellido_paterno].filter(Boolean).join(' ');
      empRole = empRole || emp.rol_nombre || 'Empleado';
      plantName = plantName ?? emp.planta_nombre ?? null;
    }
  }

  const finalName = empName || `Empleado #${idStr}`;
  const finalRole = empRole || 'Empleado';
  const insideGeofence = extra.inside_geofence !== undefined ? Boolean(extra.inside_geofence) : null;

  return queryOne(
    `INSERT INTO public.locations
       (id_externo, name, role, lat, lng, updated_at, inside_geofence, nombre_planta)
     VALUES ($1, $2, $3, $4, $5, NOW(), COALESCE($6, true), $7)
     ON CONFLICT (id_externo) DO UPDATE SET
       lat = EXCLUDED.lat,
       lng = EXCLUDED.lng,
       updated_at = NOW(),
       name = COALESCE($8, public.locations.name),
       role = COALESCE($9, public.locations.role),
       inside_geofence = COALESCE($6, public.locations.inside_geofence),
       nombre_planta = COALESCE($7, public.locations.nombre_planta)
     RETURNING *`,
    [
      idStr,
      finalName,
      finalRole,
      lat,
      lng,
      insideGeofence,
      plantName ?? null,
      empName || null,
      empRole || null,
    ]
  );
}

export async function getLocations() {
  const [locations, empleadosRaw] = await Promise.all([
    query(
      'SELECT id_externo, name, role, lat, lng, updated_at, inside_geofence, nombre_planta FROM public.locations'
    ),
    query(
      `SELECT
         e.id_empleado,
         e.id_externo,
         e.nombre,
         e.apellido_paterno,
         r.nombre AS rol_nombre
       FROM public.empleados e
       LEFT JOIN public.roles r ON r.id_rol = e.id_rol`
    ),
  ]);

  const empById = new Map();
  const empByExterno = new Map();

  for (const row of empleadosRaw) {
    const emp = {
      id_empleado: row.id_empleado,
      id_externo: row.id_externo,
      nombre: row.nombre,
      apellido_paterno: row.apellido_paterno,
      roles: row.rol_nombre ? { nombre: row.rol_nombre } : null,
    };
    empById.set(String(emp.id_empleado), emp);
    if (emp.id_externo) {
      empByExterno.set(String(emp.id_externo), emp);
    }
  }

  return (locations || []).map((loc) => {
    const key = String(loc.id_externo);
    const emp = empById.get(key) || empByExterno.get(key) || null;
    const fullName =
      loc.name ||
      (emp ? [emp.nombre, emp.apellido_paterno].filter(Boolean).join(' ') : null) ||
      `Empleado #${loc.id_externo}`;
    const roleName = loc.role || emp?.roles?.nombre || 'Empleado';

    return {
      id_externo: loc.id_externo,
      id_empleado: emp ? emp.id_empleado : loc.id_externo,
      employee_id: emp ? emp.id_empleado : loc.id_externo,
      name: fullName,
      role: roleName,
      lat: loc.lat,
      lng: loc.lng,
      latitud: loc.lat,
      longitud: loc.lng,
      inside_geofence: loc.inside_geofence ?? true,
      nombre_planta: loc.nombre_planta ?? null,
      updated_at: loc.updated_at,
      empleados: emp
        ? {
            id_empleado: emp.id_empleado,
            id_externo: emp.id_externo,
            nombre: emp.nombre,
            apellido_paterno: emp.apellido_paterno,
            roles: emp.roles,
          }
        : null,
    };
  });
}
