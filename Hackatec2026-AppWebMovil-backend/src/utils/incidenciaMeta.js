const META_PREFIX = '\n<!--REPORT_META:';
const META_SUFFIX = '-->';

export const ABSENCE_CAUSES = [
  'Sin aviso / No se presentó',
  'Enfermedad / Cita médica',
  'Problema de transporte',
  'Emergencia familiar / personal',
  'Permiso personal programado',
  'Retardo mayor / Turno perdido',
  'Otra causa',
];

export function encodeIncidentDescription(cleanDescription = '', meta = {}) {
  const sanitizedText = String(cleanDescription || '')
    .replace(/\n?<!--REPORT_META:[\s\S]*?-->/g, '')
    .trim();

  const cleanMeta = Object.fromEntries(
    Object.entries(meta).filter(([, value]) => value !== undefined)
  );

  return `${sanitizedText}${META_PREFIX}${JSON.stringify(cleanMeta)}${META_SUFFIX}`;
}

export function parseIncidentRecord(record = {}) {
  const rawDesc = String(record.descripcion || '');
  const markerIdx = rawDesc.indexOf(META_PREFIX);

  let cleanDescription = rawDesc.trim();
  let meta = {};

  if (markerIdx !== -1) {
    cleanDescription = rawDesc.slice(0, markerIdx).trim();
    const afterPrefix = rawDesc.slice(markerIdx + META_PREFIX.length);
    const endIdx = afterPrefix.lastIndexOf(META_SUFFIX);
    const jsonChunk = endIdx !== -1 ? afterPrefix.slice(0, endIdx) : afterPrefix;
    try {
      meta = JSON.parse(jsonChunk) || {};
    } catch {
      meta = {};
    }
  }

  const tipoLower = String(record.tipo || '').toLowerCase();
  const inferredCategory =
    meta.categoria ||
    (tipoLower.includes('solicitud') || tipoLower.includes('permiso')
      ? 'solicitud_ausencia'
      : tipoLower.includes('falta') || tipoLower.includes('ausencia') || tipoLower.includes('turno')
      ? 'falta_turno'
      : 'incidencia_operativa');

  const defaultStatus =
    inferredCategory === 'solicitud_ausencia'
      ? 'Pendiente'
      : inferredCategory === 'falta_turno'
      ? 'Injustificada'
      : 'Abierta';

  const estado =
    meta.estado ||
    record.estatus ||
    record.estado ||
    record.status ||
    defaultStatus;

  const createdDate = record.created_at ? String(record.created_at).slice(0, 10) : null;
  const fechaAusencia = meta.fecha_ausencia || record.fecha_reporte || record.fecha || createdDate;

  const prioridad =
    meta.prioridad ||
    record.prioridad ||
    record.severidad ||
    (estado === 'Injustificada' ? 'Alta' : 'Normal');

  return {
    ...record,
    descripcion: cleanDescription,
    categoria: inferredCategory,
    causa: meta.causa || record.tipo || 'Sin especificar',
    fecha_ausencia: fechaAusencia,
    estado,
    prioridad,
    origen: meta.origen || 'sistema',
    notas_supervisor: meta.notas_supervisor || '',
    reportado_por: meta.reportado_por || '',
    resuelto_por: meta.resuelto_por || '',
    resuelto_en: meta.resuelto_en || null,
    _meta: meta,
  };
}
