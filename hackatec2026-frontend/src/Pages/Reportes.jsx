import { useEffect, useId, useRef, useState } from 'react'
import { exportToExcel, exportToPDF } from '../services/exportHelpers'

const STATUS_STYLES = {
  critica: 'bg-error-container text-on-error-container border-error',
  rechazada: 'bg-error-container text-on-error-container border-error',
  pendiente: 'bg-[#fff7ed] text-[#9a3412] border-[#fed7aa]',
  abierta: 'bg-[#fff7ed] text-[#9a3412] border-[#fed7aa]',
  aprobada: 'bg-[#ecfdf3] text-[#166534] border-[#bbf7d0]',
  justificada: 'bg-[#eff6ff] text-[#1d4ed8] border-[#bfdbfe]',
  resuelto: 'bg-[#ecfdf3] text-[#166534] border-[#bbf7d0]',
}

const DEFAULT_CAUSES = [
  'Sin aviso / No se presentó',
  'Enfermedad / Cita médica',
  'Problema de transporte',
  'Emergencia familiar / personal',
  'Permiso personal programado',
  'Retardo mayor / Turno perdido',
  'Otra causa',
]

function getLocalToday() {
  return new Date().toLocaleDateString('en-CA')
}

function defaultDateRange() {
  const end = new Date()
  const start = new Date()
  start.setDate(end.getDate() - 14)
  return {
    startDate: start.toLocaleDateString('en-CA'),
    endDate: end.toLocaleDateString('en-CA'),
  }
}

function formatDateOnly(value) {
  if (!value) return 'Sin fecha'
  const clean = String(value).slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-')
    return `${d}/${m}/${y}`
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return clean
  return date.toLocaleDateString('es-MX')
}

function formatTimeOnly(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function statusKey(value, priority) {
  const source = `${value || ''} ${priority || ''}`.toLowerCase()
  if (source.includes('rechaz')) return 'rechazada'
  if (source.includes('injustif') || source.includes('crít') || source.includes('crit')) return 'critica'
  if (source.includes('aprobad')) return 'aprobada'
  if (source.includes('justif')) return 'justificada'
  if (source.includes('pend')) return 'pendiente'
  if (source.includes('resuelt') || source.includes('cerrad') || source.includes('salida registrada')) return 'resuelto'
  if (source.includes('abiert') || source.includes('en turno')) return 'abierta'
  return 'neutral'
}

function attachLightDismissFallback(dialogEl) {
  if (!dialogEl || 'closedBy' in HTMLDialogElement.prototype) return () => {}

  const isOutside = (e) => {
    const r = dialogEl.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }

  let pressedOutside = false
  const onDown = (e) => {
    pressedOutside = isOutside(e)
  }
  const onUp = (e) => {
    if (pressedOutside && isOutside(e)) {
      dialogEl.close('')
    }
  }
  const onClose = () => {
    dialogEl.returnValue = ''
  }

  dialogEl.addEventListener('pointerdown', onDown)
  dialogEl.addEventListener('pointerup', onUp)
  dialogEl.addEventListener('close', onClose)

  return () => {
    dialogEl.removeEventListener('pointerdown', onDown)
    dialogEl.removeEventListener('pointerup', onUp)
    dialogEl.removeEventListener('close', onClose)
  }
}

function mapAttendanceForExport(rows) {
  return rows.map((row) => ({
    Empleado: row.empleado,
    Codigo: row.id_externo || '',
    Rol: row.rol || 'Empleado',
    Planta: row.ubicacion,
    Fecha: formatDateOnly(row.fecha),
    Hora_Entrada: formatTimeOnly(row.hora_entrada),
    Hora_Salida: row.hora_salida ? formatTimeOnly(row.hora_salida) : 'Sin salida',
    Horas_Trabajadas: row.horas_trabajadas ?? 0,
    Estado: row.estatus_turno || row.estatus || 'Registrado',
  }))
}

function mapIncidentsForExport(rows) {
  return rows.map((row) => ({
    Folio: row.folio,
    Fecha: formatDateOnly(row.fecha),
    Empleado: row.empleado,
    Planta: row.ubicacion,
    Tipo: row.tipo || 'Sin tipo',
    Causa: row.causa || 'Sin especificar',
    Estado: row.estado || 'Sin estado',
    Origen: row.origen === 'app_movil' ? 'Celular' : 'PC Supervisor',
    Motivo_Descripcion: row.descripcion || '',
    Notas_Supervisor: row.notas_supervisor || '',
  }))
}

function downloadCsv(attendanceRows, incidentRows) {
  const sections = []

  const attExport = mapAttendanceForExport(attendanceRows)
  if (attExport.length > 0) {
    const h1 = Object.keys(attExport[0])
    sections.push('=== ENTRADAS Y SALIDAS ===')
    sections.push(h1.join(','))
    for (const r of attExport) {
      sections.push(h1.map((k) => `"${String(r[k] ?? '').replaceAll('"', '""')}"`).join(','))
    }
  }

  const incExport = mapIncidentsForExport(incidentRows)
  if (incExport.length > 0) {
    if (sections.length > 0) sections.push('')
    const h2 = Object.keys(incExport[0])
    sections.push('=== FALTAS Y SOLICITUDES DE AUSENCIA ===')
    sections.push(h2.join(','))
    for (const r of incExport) {
      sections.push(h2.map((k) => `"${String(r[k] ?? '').replaceAll('"', '""')}"`).join(','))
    }
  }

  if (sections.length === 0) return

  const blob = new Blob(['\uFEFF' + sections.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `reporte-operativo-${getLocalToday()}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export default function Reports() {
  const [dateRange] = useState(defaultDateRange)
  const [startDate, setStartDate] = useState(dateRange.startDate)
  const [endDate, setEndDate] = useState(dateRange.endDate)
  const [refreshTick, setRefreshTick] = useState(0)

  const [statusFilter, setStatusFilter] = useState('todos')
  const [attendanceSearch, setAttendanceSearch] = useState('')
  const [attendanceFilter, setAttendanceFilter] = useState('todos')

  const [reportData, setReportData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionBanner, setActionBanner] = useState('')

  // Modal: Reportar Falta desde PC
  const faltaDialogRef = useRef(null)
  const faltaTitleId = useId()
  const [faltaForm, setFaltaForm] = useState({
    id_empleado: '',
    fecha_ausencia: getLocalToday(),
    causa: DEFAULT_CAUSES[0],
    justificada: false,
    descripcion: '',
  })
  const [faltaSubmitting, setFaltaSubmitting] = useState(false)
  const [faltaError, setFaltaError] = useState('')

  // Modal: Aprobar / Rechazar Solicitud de Ausencia o cambiar estado
  const resolveDialogRef = useRef(null)
  const resolveTitleId = useId()
  const [selectedRequest, setSelectedRequest] = useState(null)
  const [targetStatus, setTargetStatus] = useState('Aprobada')
  const [supervisorNotes, setSupervisorNotes] = useState('')
  const [resolveSubmitting, setResolveSubmitting] = useState(false)
  const [resolveError, setResolveError] = useState('')

  const attCaptionId = useId()
  const incCaptionId = useId()

  useEffect(() => {
    const clean1 = attachLightDismissFallback(faltaDialogRef.current)
    const clean2 = attachLightDismissFallback(resolveDialogRef.current)
    return () => {
      clean1()
      clean2()
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadReport() {
      setLoading(true)
      setError('')

      try {
        const params = new URLSearchParams({
          start_date: startDate,
          end_date: endDate,
          limit: '1000',
        })

        const res = await fetch(`/api/reportes?${params.toString()}`, {
          credentials: 'include',
        })
        const json = await res.json().catch(() => null)

        if (!res.ok || json?.success === false) {
          throw new Error(json?.error || 'No se pudo cargar el reporte')
        }

        if (!cancelled) setReportData(json.data)
      } catch (err) {
        if (!cancelled) setError(err.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadReport()
    return () => {
      cancelled = true
    }
  }, [startDate, endDate, refreshTick])

  const summary = reportData?.summary ?? {}
  const incidents = reportData?.incidencias ?? []
  const solicitudes = reportData?.solicitudes_ausencia ?? []
  const attendances = reportData?.asistencias ?? []
  const chartData = reportData?.grafica_asistencia ?? []
  const causeSummary = reportData?.resumen_causas ?? []
  const activeEmployees = reportData?.empleados_activos ?? []
  const absentToday = reportData?.ausentes_hoy ?? []
  const causesCatalog = reportData?.causas_catalogo ?? DEFAULT_CAUSES

  const filteredIncidents = incidents.filter((incident) => {
    if (statusFilter === 'todos') return true
    if (statusFilter === 'faltas') return incident.categoria === 'falta_turno'
    if (statusFilter === 'solicitudes') return incident.categoria === 'solicitud_ausencia'
    return statusKey(incident.estado, incident.prioridad) === statusFilter
  })

  const filteredAttendances = attendances.filter((att) => {
    if (attendanceFilter === 'completado' && !(att.hora_entrada && att.hora_salida)) return false
    if (attendanceFilter === 'en_turno' && !(att.hora_entrada && !att.hora_salida)) return false
    if (attendanceSearch.trim()) {
      const q = attendanceSearch.trim().toLowerCase()
      return (
        String(att.empleado || '').toLowerCase().includes(q) ||
        String(att.id_externo || '').toLowerCase().includes(q) ||
        String(att.ubicacion || '').toLowerCase().includes(q)
      )
    }
    return true
  })

  const maxChartValue = Math.max(
    ...chartData.flatMap((d) => [d.vinieron || 0, d.faltaron || 0]),
    1
  )

  const openFaltaModal = (prefillEmployeeId = '') => {
    setFaltaError('')
    setFaltaForm({
      id_empleado: prefillEmployeeId
        ? String(prefillEmployeeId)
        : activeEmployees[0]?.id_empleado
        ? String(activeEmployees[0].id_empleado)
        : '',
      fecha_ausencia: getLocalToday(),
      causa: causesCatalog[0] || DEFAULT_CAUSES[0],
      justificada: false,
      descripcion: '',
    })
    if (faltaDialogRef.current && !faltaDialogRef.current.open) {
      faltaDialogRef.current.showModal()
    }
  }

  const handleSubmitFalta = async (e) => {
    e.preventDefault()
    if (!faltaForm.id_empleado) {
      setFaltaError('Selecciona al empleado que faltó a su turno.')
      return
    }

    setFaltaSubmitting(true)
    setFaltaError('')
    try {
      const res = await fetch('/api/reportes/falta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          id_empleado: Number(faltaForm.id_empleado),
          fecha_ausencia: faltaForm.fecha_ausencia,
          causa: faltaForm.causa,
          justificada: faltaForm.justificada,
          descripcion: faltaForm.descripcion,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error || 'No se pudo registrar la falta.')
      }

      faltaDialogRef.current?.close('saved')
      setActionBanner('Falta de empleado registrada correctamente.')
      setRefreshTick((n) => n + 1)
    } catch (err) {
      setFaltaError(err.message)
    } finally {
      setFaltaSubmitting(false)
    }
  }

  const openResolveModal = (incident, desiredStatus) => {
    setSelectedRequest(incident)
    setTargetStatus(desiredStatus)
    setSupervisorNotes(incident.notas_supervisor || '')
    setResolveError('')
    if (resolveDialogRef.current && !resolveDialogRef.current.open) {
      resolveDialogRef.current.showModal()
    }
  }

  const handleSubmitResolve = async (e) => {
    e.preventDefault()
    if (!selectedRequest?.id_incidencia) return

    setResolveSubmitting(true)
    setResolveError('')
    try {
      const res = await fetch(`/api/reportes/incidencias/${selectedRequest.id_incidencia}/estado`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          estado: targetStatus,
          notas_supervisor: supervisorNotes,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error || 'No se pudo actualizar el estado.')
      }

      resolveDialogRef.current?.close('resolved')
      setActionBanner(
        `Registro ${selectedRequest.folio} actualizado a estado "${targetStatus}".`
      )
      setRefreshTick((n) => n + 1)
    } catch (err) {
      setResolveError(err.message)
    } finally {
      setResolveSubmitting(false)
    }
  }

  const canExport = filteredAttendances.length > 0 || filteredIncidents.length > 0

  const handleExport = (format) => {
    if (!canExport) return
    const fileName = `reporte-operativo-${getLocalToday()}`
    const payload = {
      summary,
      asistencias: mapAttendanceForExport(filteredAttendances),
      incidencias: mapIncidentsForExport(filteredIncidents),
    }

    if (format === 'excel') {
      exportToExcel(payload, fileName)
      return
    }
    exportToPDF(payload, fileName, 'Reporte de Asistencia, Entradas/Salidas y Faltas')
  }

  return (
    <main className="flex-1 overflow-y-auto p-gutter md:p-lg space-y-lg bg-background">
      {/* Encabezado y Controles */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-md">
        <div>
          <h2 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-primary">
            Reportes de Asistencia, Ausencias y Faltas
          </h2>
          <p className="font-body-lg text-body-lg text-on-surface-variant mt-xs">
            Control de entradas y salidas, aprobación de permisos solicitados desde celular y registro de faltas por turno.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          <DateInput label="Inicio" value={startDate} onChange={setStartDate} />
          <DateInput label="Fin" value={endDate} onChange={setEndDate} />

          <button
            type="button"
            onClick={() => openFaltaModal('')}
            className="h-11 px-md bg-secondary-container text-white font-label-lg text-label-lg rounded-lg hover:opacity-95 transition-opacity shadow-sm flex items-center gap-xs cursor-pointer"
          >
            <span translate="no" className="material-symbols-outlined notranslate text-[18px]">person_off</span>
            Reportar Falta
          </button>

          <button
            type="button"
            onClick={() => handleExport('pdf')}
            disabled={!canExport}
            className="h-11 px-md bg-surface-container text-primary border border-outline-variant font-label-md text-label-md rounded-lg hover:bg-surface-container-high transition-colors shadow-sm flex items-center gap-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span translate="no" className="material-symbols-outlined notranslate text-[18px]">picture_as_pdf</span>
            PDF
          </button>
          <button
            type="button"
            onClick={() => handleExport('excel')}
            disabled={!canExport}
            className="h-11 px-md bg-surface-container text-primary border border-outline-variant font-label-md text-label-md rounded-lg hover:bg-surface-container-high transition-colors shadow-sm flex items-center gap-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span translate="no" className="material-symbols-outlined notranslate text-[18px]">grid_on</span>
            Excel
          </button>
          <button
            type="button"
            onClick={() => downloadCsv(filteredAttendances, filteredIncidents)}
            disabled={!canExport}
            className="h-11 px-md bg-primary text-on-primary font-label-md text-label-md rounded-lg hover:bg-primary-container transition-colors shadow-sm flex items-center gap-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span translate="no" className="material-symbols-outlined notranslate text-[18px]">download</span>
            CSV
          </button>
        </div>
      </div>

      {actionBanner && (
        <div className="bg-[#ecfdf3] text-[#166534] border border-[#bbf7d0] rounded-lg px-md py-sm flex items-center justify-between gap-sm">
          <div className="flex items-center gap-xs font-body-md text-body-md">
            <span translate="no" className="material-symbols-outlined notranslate text-[18px]">check_circle</span>
            <span>{actionBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner('')}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}

      {error && (
        <div className="bg-error-container text-on-error-container border border-error rounded-lg p-md font-body-md text-body-md">
          {error}
        </div>
      )}

      {/* Tarjetas de Resumen */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <MetricCard
          title="Vinieron Hoy"
          subtitle={`${summary.asistencias_con_entrada ?? 0} entradas en el periodo`}
          icon="how_to_reg"
          value={loading ? '-' : summary.vinieron_hoy ?? 0}
          tone="success"
        />
        <MetricCard
          title="Faltaron Hoy"
          subtitle={`${summary.faltas_reportadas ?? 0} faltas reportadas por supervisor`}
          icon="person_off"
          value={loading ? '-' : summary.faltaron_hoy ?? 0}
          tone="error"
        />
        <MetricCard
          title="Permisos por Aprobar"
          subtitle={`${summary.solicitudes_aprobadas ?? 0} ausencias aprobadas`}
          icon="pending_actions"
          value={loading ? '-' : summary.solicitudes_pendientes ?? 0}
          tone="warning"
        />
        <MetricCard
          title="Salidas Cerradas"
          subtitle={`${summary.horas_trabajadas ?? 0} h trabajadas acumuladas`}
          icon="schedule"
          value={loading ? '-' : `${summary.tasa_cierre_asistencia ?? 0}%`}
          tone="neutral"
        />
      </div>

      {/* Gráfica Vinieron vs Faltaron + Panel lateral de Causas y Ausentes de Hoy */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <section className="xl:col-span-8 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden flex flex-col">
          <div className="px-md py-sm border-b border-outline-variant bg-surface flex flex-wrap items-center justify-between gap-sm">
            <div>
              <h3 className="font-headline-sm text-headline-sm text-primary flex items-center gap-xs">
                <span translate="no" className="material-symbols-outlined notranslate text-[20px]">bar_chart</span>
                Asistencia por Día: Cuántos Vinieron vs. Cuántos Faltaron
              </h3>
              <p className="font-body-md text-body-md text-on-surface-variant">
                Comparativa diaria sobre {summary.total_empleados_activos ?? 0} empleados activos en plantilla
              </p>
            </div>

            <div className="flex items-center gap-md text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#166534]">
                <span className="w-3 h-3 rounded-sm bg-[#15803d] inline-block" />
                Vinieron ({summary.total_vinieron_rango ?? 0})
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#991b1b]">
                <span className="w-3 h-3 rounded-sm bg-[#dc2626] inline-block" />
                Faltaron ({summary.total_faltas_rango ?? 0})
              </span>
            </div>
          </div>

          <div className="p-md flex-1 flex flex-col justify-end min-h-[290px]">
            {loading ? (
              <div className="w-full py-xl text-center text-on-surface-variant font-body-md text-body-md">
                Cargando gráfica de asistencia...
              </div>
            ) : chartData.length === 0 ? (
              <div className="w-full py-xl text-center text-on-surface-variant font-body-md text-body-md">
                Sin registros en el rango seleccionado.
              </div>
            ) : (
              <div className="overflow-x-auto pb-xs">
                <div className="min-w-[520px] h-[240px] flex items-end gap-sm pt-6 px-xs border-b border-outline-variant">
                  {chartData.slice(-14).map((day) => {
                    const cameHeight =
                      day.vinieron > 0 ? Math.max(Math.round((day.vinieron / maxChartValue) * 165), 10) : 3
                    const absentHeight =
                      day.faltaron > 0 ? Math.max(Math.round((day.faltaron / maxChartValue) * 165), 10) : 3

                    return (
                      <div
                        key={day.date}
                        className="flex-1 min-w-[42px] flex flex-col items-center gap-1 group"
                        title={`${formatDateOnly(day.date)} — Vinieron: ${day.vinieron} | Faltaron: ${day.faltaron} (${day.faltas_reportadas} reportadas, ${day.permisos_aprobados} permisos aprobados)`}
                      >
                        <div className="w-full flex items-end justify-center gap-1 h-[190px]">
                          <div className="flex flex-col items-center justify-end flex-1 max-w-[20px]">
                            <span className="text-[10px] font-bold text-[#166534] mb-0.5">
                              {day.vinieron}
                            </span>
                            <div
                              className="w-full bg-[#15803d] rounded-t transition-all group-hover:opacity-85"
                              style={{ height: `${cameHeight}px` }}
                            />
                          </div>
                          <div className="flex flex-col items-center justify-end flex-1 max-w-[20px]">
                            <span className="text-[10px] font-bold text-[#991b1b] mb-0.5">
                              {day.faltaron}
                            </span>
                            <div
                              className="w-full bg-[#dc2626] rounded-t transition-all group-hover:opacity-85"
                              style={{ height: `${absentHeight}px` }}
                            />
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-on-surface-variant pb-1">
                          {day.date.slice(5)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Causas de Inasistencia + Empleados sin entrada hoy */}
        <aside className="xl:col-span-4 flex flex-col gap-gutter">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
            <div className="px-md py-sm border-b border-outline-variant bg-surface">
              <h3 className="font-headline-sm text-headline-sm text-primary flex items-center gap-xs">
                <span translate="no" className="material-symbols-outlined notranslate text-[18px]">pie_chart</span>
                Causas de Inasistencia
              </h3>
            </div>
            <div className="p-md space-y-xs">
              {causeSummary.length === 0 ? (
                <p className="text-on-surface-variant font-body-md text-body-md">
                  Aún no hay faltas ni permisos registrados en este periodo.
                </p>
              ) : (
                causeSummary.map((item) => (
                  <div
                    key={item.causa}
                    className="flex items-center justify-between bg-surface border border-outline-variant rounded-lg px-sm py-xs"
                  >
                    <span className="font-body-md text-body-md text-on-surface truncate pr-sm">
                      {item.causa}
                    </span>
                    <span className="font-label-lg text-label-lg text-primary bg-primary-fixed px-2 py-0.5 rounded-full">
                      {item.total}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden flex-1">
            <div className="px-md py-sm border-b border-outline-variant bg-surface flex items-center justify-between">
              <h3 className="font-headline-sm text-headline-sm text-primary flex items-center gap-xs">
                <span translate="no" className="material-symbols-outlined notranslate text-[18px]">person_alert</span>
                Sin Entrada Hoy ({absentToday.length})
              </h3>
            </div>
            <div className="p-md space-y-xs max-h-[220px] overflow-y-auto">
              {loading ? (
                <p className="text-on-surface-variant text-xs">Verificando asistencia de hoy...</p>
              ) : absentToday.length === 0 ? (
                <p className="text-[#166534] font-body-md text-body-md">
                  Todos los empleados activos registraron su entrada hoy.
                </p>
              ) : (
                absentToday.map((emp) => (
                  <div
                    key={emp.id_empleado}
                    className="flex items-center justify-between gap-sm border border-outline-variant rounded-lg px-sm py-xs bg-surface"
                  >
                    <div className="min-w-0">
                      <p className="font-label-lg text-label-lg text-primary truncate">
                        {emp.nombre_completo}
                      </p>
                      <p className="text-[11px] text-on-surface-variant truncate">
                        {emp.ubicacion} · {emp.rol}
                      </p>
                    </div>
                    {emp.reporte_hoy ? (
                      <StatusBadge status={emp.reporte_hoy.estado} />
                    ) : (
                      <button
                        type="button"
                        onClick={() => openFaltaModal(emp.id_empleado)}
                        className="shrink-0 px-2.5 py-1 rounded-md bg-error-container text-on-error-container text-[11px] font-bold hover:opacity-90 cursor-pointer"
                      >
                        Reportar falta
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Solicitudes de Ausencia enviadas desde el Celular (Aprobación en PC) */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
        <div className="px-md py-sm border-b border-outline-variant bg-surface flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h3 className="font-headline-sm text-headline-sm text-primary flex items-center gap-xs">
              <span translate="no" className="material-symbols-outlined notranslate text-[20px]">smartphone</span>
              Solicitudes de Ausencia desde Celular (Aprobación de Supervisor)
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Aprueba o rechaza los reportes enviados por empleados que solicitan faltar a su turno.
            </p>
          </div>
          <span className="px-sm py-xs rounded-full bg-[#fff7ed] text-[#9a3412] border border-[#fed7aa] text-xs font-bold">
            {summary.solicitudes_pendientes ?? 0} pendientes
          </span>
        </div>

        <div className="p-md">
          {loading ? (
            <p className="text-on-surface-variant font-body-md text-body-md">Cargando solicitudes...</p>
          ) : solicitudes.length === 0 ? (
            <p className="text-on-surface-variant font-body-md text-body-md">
              No hay solicitudes de ausencia registradas en este rango de fechas.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-md">
              {solicitudes.map((reqItem) => {
                const isPending = String(reqItem.estado).toLowerCase() === 'pendiente'
                return (
                  <article
                    key={reqItem.id_incidencia}
                    className="border border-outline-variant rounded-lg p-md bg-surface flex flex-col justify-between gap-sm"
                  >
                    <div className="space-y-xs">
                      <div className="flex items-start justify-between gap-sm">
                        <div>
                          <p className="font-label-lg text-label-lg text-primary">{reqItem.empleado}</p>
                          <p className="text-xs text-on-surface-variant">
                            {reqItem.id_externo} · {reqItem.ubicacion}
                          </p>
                        </div>
                        <StatusBadge status={reqItem.estado} />
                      </div>

                      <div className="text-xs bg-surface-container-lowest border border-outline-variant rounded p-sm space-y-1">
                        <p>
                          <strong className="text-primary">Fecha solicitada:</strong>{' '}
                          {formatDateOnly(reqItem.fecha_ausencia || reqItem.fecha)}
                        </p>
                        <p>
                          <strong className="text-primary">Causa:</strong> {reqItem.causa}
                        </p>
                        {reqItem.descripcion && (
                          <p className="text-on-surface-variant">
                            <strong className="text-primary">Motivo:</strong> {reqItem.descripcion}
                          </p>
                        )}
                        {reqItem.notas_supervisor && (
                          <p className="text-on-surface-variant border-t border-outline-variant pt-1 mt-1">
                            <strong className="text-primary">Respuesta supervisor:</strong>{' '}
                            {reqItem.notas_supervisor}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-xs pt-xs">
                      <button
                        type="button"
                        onClick={() => openResolveModal(reqItem, 'Aprobada')}
                        className={`flex-1 py-1.5 px-sm rounded-md text-xs font-bold transition-opacity cursor-pointer ${
                          isPending
                            ? 'bg-[#15803d] text-white hover:opacity-90'
                            : 'bg-surface-container text-primary border border-outline-variant hover:bg-surface-container-high'
                        }`}
                      >
                        Aprobar
                      </button>
                      <button
                        type="button"
                        onClick={() => openResolveModal(reqItem, 'Rechazada')}
                        className={`flex-1 py-1.5 px-sm rounded-md text-xs font-bold transition-opacity cursor-pointer ${
                          isPending
                            ? 'bg-[#dc2626] text-white hover:opacity-90'
                            : 'bg-surface-container text-on-error-container border border-outline-variant hover:bg-surface-container-high'
                        }`}
                      >
                        Rechazar
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* Tabla de Quién Entró, Hora de Entrada y Hora de Salida */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
        <div className="px-md py-sm border-b border-outline-variant flex flex-col md:flex-row md:items-center justify-between gap-sm bg-surface">
          <div>
            <h3 className="font-headline-sm text-headline-sm text-primary">
              Registro de Entradas y Salidas de Turno
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              {loading
                ? 'Cargando asistencias...'
                : `${filteredAttendances.length} registros de entrada y salida`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-sm">
            <input
              type="search"
              value={attendanceSearch}
              onChange={(e) => setAttendanceSearch(e.target.value)}
              placeholder="Buscar empleado o planta..."
              aria-label="Buscar empleado o planta en asistencias"
              className="h-10 bg-surface-container-lowest border border-outline-variant rounded-lg px-sm font-body-md text-body-md text-on-surface outline-none focus:border-primary"
            />
            <select
              value={attendanceFilter}
              onChange={(e) => setAttendanceFilter(e.target.value)}
              aria-label="Filtrar estado de turno"
              className="h-10 bg-surface-container-lowest border border-outline-variant rounded-lg px-sm font-body-md text-body-md text-on-surface outline-none focus:border-primary"
            >
              <option value="todos">Todos los turnos</option>
              <option value="completado">Con entrada y salida</option>
              <option value="en_turno">En planta (sin salida)</option>
            </select>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby={attCaptionId}
          className="report-table-wrapper"
        >
          <table
            className="w-full text-left"
            style={{
              '--label-2': '"Planta"',
              '--label-3': '"Fecha"',
              '--label-4': '"Hora Entrada"',
              '--label-5': '"Hora Salida"',
              '--label-6': '"Horas"',
              '--label-7': '"Estado"',
            }}
          >
            <caption id={attCaptionId} className="sr-only">
              Registro detallado de quién entró, hora de entrada y hora de salida
            </caption>
            <thead>
              <tr className="bg-surface border-b-2 border-primary text-primary font-label-md text-label-md uppercase">
                <th scope="col" className="p-sm pl-md font-semibold bg-surface">Empleado</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Planta</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Fecha</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Hora de Entrada</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Hora de Salida</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Horas</th>
                <th scope="col" className="p-sm pr-md font-semibold bg-surface">Estado</th>
              </tr>
            </thead>
            <tbody className="font-body-md text-body-md text-on-surface">
              {loading && <TableState colSpan={7} text="Cargando entradas y salidas..." />}
              {!loading && filteredAttendances.length === 0 && (
                <TableState colSpan={7} text="No hay registros de entrada/salida en el rango seleccionado." />
              )}
              {!loading &&
                filteredAttendances.map((att, idx) => (
                  <tr
                    key={att.id_asistencia ?? `${att.id_empleado}-${att.fecha}-${idx}`}
                    className="border-b border-outline-variant hover:bg-surface-container-low transition-colors"
                  >
                    <th scope="row" className="p-sm pl-md font-semibold text-primary text-left">
                      <div>{att.empleado}</div>
                      <div className="text-[11px] font-normal text-on-surface-variant">
                        {att.id_externo} · {att.rol}
                      </div>
                    </th>
                    <td className="p-sm border-b border-outline-variant">{att.ubicacion}</td>
                    <td className="p-sm whitespace-nowrap border-b border-outline-variant">
                      {formatDateOnly(att.fecha)}
                    </td>
                    <td className="p-sm whitespace-nowrap font-code-md text-[#166534] font-semibold border-b border-outline-variant">
                      {formatTimeOnly(att.hora_entrada)}
                    </td>
                    <td className="p-sm whitespace-nowrap font-code-md border-b border-outline-variant">
                      {att.hora_salida ? (
                        <span className="text-primary font-semibold">
                          {formatTimeOnly(att.hora_salida)}
                        </span>
                      ) : (
                        <span className="text-[#9a3412] text-xs font-semibold">En planta · Sin salida</span>
                      )}
                    </td>
                    <td className="p-sm whitespace-nowrap border-b border-outline-variant">
                      {att.horas_trabajadas ? `${att.horas_trabajadas} h` : '—'}
                    </td>
                    <td className="p-sm pr-md border-b border-outline-variant">
                      <StatusBadge status={att.estatus_turno} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bitácora General de Faltas, Ausencias e Incidencias */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
        <div className="px-md py-sm border-b border-outline-variant flex flex-col md:flex-row md:items-center justify-between gap-sm bg-surface">
          <div>
            <h3 className="font-headline-sm text-headline-sm text-primary">
              Bitácora de Faltas por Causa, Ausencias e Incidencias
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              {loading ? 'Cargando registros...' : `${filteredIncidents.length} reportes encontrados`}
            </p>
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar bitácora de faltas e incidencias"
            className="h-10 bg-surface-container-lowest border border-outline-variant rounded-lg px-sm font-body-md text-body-md text-on-surface outline-none focus:border-primary"
          >
            <option value="todos">Todos los registros</option>
            <option value="faltas">Faltas reportadas por supervisor</option>
            <option value="solicitudes">Solicitudes de ausencia (celular)</option>
            <option value="pendiente">Pendientes de aprobación</option>
            <option value="aprobada">Aprobadas</option>
            <option value="justificada">Justificadas</option>
            <option value="critica">Injustificadas / Críticas</option>
          </select>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby={incCaptionId}
          className="report-table-wrapper"
        >
          <table
            className="w-full text-left"
            style={{
              '--label-2': '"Fecha"',
              '--label-3': '"Tipo / Origen"',
              '--label-4': '"Causa"',
              '--label-5': '"Detalle"',
              '--label-6': '"Estado"',
              '--label-7': '"Acción"',
            }}
          >
            <caption id={incCaptionId} className="sr-only">
              Bitácora de faltas por causa, solicitudes de ausencia e incidencias operativas
            </caption>
            <thead>
              <tr className="bg-surface border-b-2 border-primary text-primary font-label-md text-label-md uppercase">
                <th scope="col" className="p-sm pl-md font-semibold bg-surface">Empleado / Folio</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Fecha</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Tipo / Origen</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Causa</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Detalle / Motivo</th>
                <th scope="col" className="p-sm font-semibold bg-surface">Estado</th>
                <th scope="col" className="p-sm pr-md font-semibold bg-surface">Acción</th>
              </tr>
            </thead>
            <tbody className="font-body-md text-body-md text-on-surface">
              {loading && <TableState colSpan={7} text="Cargando reportes..." />}
              {!loading && !error && filteredIncidents.length === 0 && (
                <TableState colSpan={7} text="No hay faltas ni incidencias en el rango seleccionado." />
              )}
              {!loading &&
                filteredIncidents.map((incident, index) => (
                  <tr
                    key={incident.id_incidencia ?? incident.folio ?? index}
                    className="border-b border-outline-variant hover:bg-surface-container-low transition-colors"
                  >
                    <th scope="row" className="p-sm pl-md text-left font-semibold text-primary">
                      <div>{incident.empleado}</div>
                      <div className="text-[11px] font-code-md text-on-surface-variant">
                        {incident.folio} · {incident.ubicacion}
                      </div>
                    </th>
                    <td className="p-sm whitespace-nowrap text-on-surface-variant border-b border-outline-variant">
                      {formatDateOnly(incident.fecha)}
                    </td>
                    <td className="p-sm border-b border-outline-variant">
                      <div className="font-medium text-primary">{incident.tipo || 'Incidencia'}</div>
                      <div className="text-[11px] text-on-surface-variant">
                        {incident.origen === 'app_movil' ? 'Desde Celular' : 'Supervisor PC'}
                      </div>
                    </td>
                    <td className="p-sm border-b border-outline-variant">{incident.causa || '—'}</td>
                    <td className="p-sm max-w-[260px] border-b border-outline-variant">
                      <p className="truncate" title={incident.descripcion}>
                        {incident.descripcion || 'Sin observaciones'}
                      </p>
                      {incident.notas_supervisor && (
                        <p className="text-[11px] text-on-surface-variant truncate">
                          Nota: {incident.notas_supervisor}
                        </p>
                      )}
                    </td>
                    <td className="p-sm border-b border-outline-variant">
                      <StatusBadge status={incident.estado} priority={incident.prioridad} />
                    </td>
                    <td className="p-sm pr-md whitespace-nowrap border-b border-outline-variant">
                      {incident.categoria === 'solicitud_ausencia' ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openResolveModal(incident, 'Aprobada')}
                            className="px-2 py-1 rounded bg-[#ecfdf3] text-[#166534] border border-[#bbf7d0] text-[11px] font-bold hover:opacity-85 cursor-pointer"
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => openResolveModal(incident, 'Rechazada')}
                            className="px-2 py-1 rounded bg-error-container text-on-error-container text-[11px] font-bold hover:opacity-85 cursor-pointer"
                          >
                            Rechazar
                          </button>
                        </div>
                      ) : incident.categoria === 'falta_turno' ? (
                        <button
                          type="button"
                          onClick={() =>
                            openResolveModal(
                              incident,
                              incident.estado === 'Justificada' ? 'Injustificada' : 'Justificada'
                            )
                          }
                          className="px-2.5 py-1 rounded bg-surface-container text-primary border border-outline-variant text-[11px] font-semibold hover:bg-surface-container-high cursor-pointer"
                        >
                          {incident.estado === 'Justificada' ? 'Marcar Injustificada' : 'Justificar Falta'}
                        </button>
                      ) : (
                        <span className="text-xs text-outline">—</span>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Nativo <dialog>: Reportar Falta desde la PC */}
      <dialog
        ref={faltaDialogRef}
        aria-labelledby={faltaTitleId}
        {...{ closedby: 'any' }}
        className="rounded-xl border border-outline-variant bg-surface-container-lowest p-0 shadow-xl w-full max-w-lg m-auto text-on-surface"
      >
        <form onSubmit={handleSubmitFalta} className="p-lg space-y-md">
          <div className="flex items-start justify-between gap-sm border-b border-outline-variant pb-sm">
            <div>
              <h1 id={faltaTitleId} className="font-headline-sm text-headline-sm text-primary">
                Reportar Falta de Empleado a su Turno
              </h1>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Registra desde supervisión cuando un trabajador no llegó a su turno y la causa.
              </p>
            </div>
            <button
              type="button"
              aria-label="Cerrar ventana de reporte de falta"
              onClick={() => faltaDialogRef.current?.close('cancel')}
              className="p-1 rounded-full hover:bg-surface-container text-on-surface-variant cursor-pointer"
            >
              <span translate="no" className="material-symbols-outlined notranslate text-[20px]">close</span>
            </button>
          </div>

          {faltaError && (
            <div className="bg-error-container text-on-error-container border border-error rounded-lg p-sm text-xs">
              {faltaError}
            </div>
          )}

          <div className="space-y-sm">
            <label className="block space-y-1">
              <span className="font-label-md text-label-md text-primary">Empleado *</span>
              <select
                autoFocus
                required
                value={faltaForm.id_empleado}
                onChange={(e) => setFaltaForm((prev) => ({ ...prev, id_empleado: e.target.value }))}
                className="w-full h-11 rounded-lg border border-outline-variant bg-surface px-sm font-body-md text-body-md text-on-surface"
              >
                <option value="">Selecciona un empleado...</option>
                {activeEmployees.map((emp) => (
                  <option key={emp.id_empleado} value={emp.id_empleado}>
                    {emp.nombre_completo} ({emp.id_externo} · {emp.ubicacion})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
              <label className="block space-y-1">
                <span className="font-label-md text-label-md text-primary">Fecha del turno *</span>
                <input
                  type="date"
                  required
                  value={faltaForm.fecha_ausencia}
                  onChange={(e) =>
                    setFaltaForm((prev) => ({ ...prev, fecha_ausencia: e.target.value }))
                  }
                  className="w-full h-11 rounded-lg border border-outline-variant bg-surface px-sm font-body-md text-body-md text-on-surface"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-label-md text-label-md text-primary">Clasificación</span>
                <select
                  value={faltaForm.justificada ? 'justificada' : 'injustificada'}
                  onChange={(e) =>
                    setFaltaForm((prev) => ({
                      ...prev,
                      justificada: e.target.value === 'justificada',
                    }))
                  }
                  className="w-full h-11 rounded-lg border border-outline-variant bg-surface px-sm font-body-md text-body-md text-on-surface"
                >
                  <option value="injustificada">Falta Injustificada</option>
                  <option value="justificada">Falta Justificada</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-label-md text-label-md text-primary">
                Causa por la que no llegó a su turno *
              </span>
              <select
                required
                value={faltaForm.causa}
                onChange={(e) => setFaltaForm((prev) => ({ ...prev, causa: e.target.value }))}
                className="w-full h-11 rounded-lg border border-outline-variant bg-surface px-sm font-body-md text-body-md text-on-surface"
              >
                {causesCatalog.map((cause) => (
                  <option key={cause} value={cause}>
                    {cause}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-label-md text-label-md text-primary">
                Observaciones del supervisor
              </span>
              <textarea
                rows={3}
                value={faltaForm.descripcion}
                onChange={(e) =>
                  setFaltaForm((prev) => ({ ...prev, descripcion: e.target.value }))
                }
                placeholder="Detalles adicionales sobre el turno o aviso del trabajador..."
                className="w-full rounded-lg border border-outline-variant bg-surface p-sm font-body-md text-body-md text-on-surface"
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-sm pt-sm border-t border-outline-variant">
            <button
              type="button"
              onClick={() => faltaDialogRef.current?.close('cancel')}
              className="h-10 px-md rounded-lg border border-outline-variant bg-surface text-on-surface font-label-md text-label-md cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={faltaSubmitting}
              className="h-10 px-md rounded-lg bg-secondary-container text-white font-label-lg text-label-lg disabled:opacity-50 cursor-pointer"
            >
              {faltaSubmitting ? 'Guardando...' : 'Registrar Falta'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Modal Nativo <dialog>: Aprobar / Rechazar Solicitud de Ausencia */}
      <dialog
        ref={resolveDialogRef}
        aria-labelledby={resolveTitleId}
        {...{ closedby: 'any' }}
        className="rounded-xl border border-outline-variant bg-surface-container-lowest p-0 shadow-xl w-full max-w-md m-auto text-on-surface"
      >
        <form onSubmit={handleSubmitResolve} className="p-lg space-y-md">
          <div className="flex items-start justify-between gap-sm border-b border-outline-variant pb-sm">
            <div>
              <h1 id={resolveTitleId} className="font-headline-sm text-headline-sm text-primary">
                Confirmar Estado: {targetStatus}
              </h1>
              {selectedRequest && (
                <p className="text-xs text-on-surface-variant mt-0.5">
                  {selectedRequest.empleado} · Fecha: {formatDateOnly(selectedRequest.fecha)}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="Cerrar ventana de confirmación"
              onClick={() => resolveDialogRef.current?.close('cancel')}
              className="p-1 rounded-full hover:bg-surface-container text-on-surface-variant cursor-pointer"
            >
              <span translate="no" className="material-symbols-outlined notranslate text-[20px]">close</span>
            </button>
          </div>

          {resolveError && (
            <div className="bg-error-container text-on-error-container border border-error rounded-lg p-sm text-xs">
              {resolveError}
            </div>
          )}

          {selectedRequest && (
            <div className="bg-surface rounded-lg border border-outline-variant p-sm text-xs space-y-1">
              <p>
                <strong>Causa reportada:</strong> {selectedRequest.causa}
              </p>
              <p>
                <strong>Motivo:</strong> {selectedRequest.descripcion || 'Sin descripción adicional'}
              </p>
            </div>
          )}

          <label className="block space-y-1">
            <span className="font-label-md text-label-md text-primary">
              Comentario para el empleado (opcional)
            </span>
            <textarea
              autoFocus
              rows={3}
              value={supervisorNotes}
              onChange={(e) => setSupervisorNotes(e.target.value)}
              placeholder="Ej. Permiso autorizado por supervisión / Se requiere justificante médico..."
              className="w-full rounded-lg border border-outline-variant bg-surface p-sm font-body-md text-body-md text-on-surface"
            />
          </label>

          <div className="flex items-center justify-end gap-sm pt-sm border-t border-outline-variant">
            <button
              type="button"
              onClick={() => resolveDialogRef.current?.close('cancel')}
              className="h-10 px-md rounded-lg border border-outline-variant bg-surface text-on-surface font-label-md text-label-md cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={resolveSubmitting}
              className={`h-10 px-md rounded-lg text-white font-label-lg text-label-lg disabled:opacity-50 cursor-pointer ${
                targetStatus === 'Rechazada' || targetStatus === 'Injustificada'
                  ? 'bg-[#dc2626]'
                  : 'bg-[#15803d]'
              }`}
            >
              {resolveSubmitting ? 'Actualizando...' : `Confirmar ${targetStatus}`}
            </button>
          </div>
        </form>
      </dialog>
    </main>
  )
}

function DateInput({ label, value, onChange }) {
  return (
    <label className="flex items-center gap-xs h-11 px-sm bg-surface-container-lowest border border-outline-variant rounded-lg">
      <span className="font-label-md text-label-md text-on-surface-variant">{label}</span>
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="border-0 bg-transparent p-0 font-body-md text-body-md text-primary focus:ring-0"
      />
    </label>
  )
}

function MetricCard({ title, subtitle, icon, value, tone = 'neutral' }) {
  const tones = {
    neutral: 'text-primary bg-primary-fixed',
    warning: 'text-[#9a3412] bg-[#fff7ed]',
    error: 'text-error bg-error-container',
    success: 'text-[#166534] bg-[#ecfdf3]',
  }

  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-md shadow-sm">
      <div className="flex justify-between items-start mb-xs">
        <span className="font-label-md text-label-md text-on-surface-variant uppercase">{title}</span>
        <span
          translate="no"
          className={`material-symbols-outlined notranslate text-[22px] rounded-lg p-xs ${tones[tone]}`}
        >
          {icon}
        </span>
      </div>
      <div className="font-headline-lg text-headline-lg text-primary">{value}</div>
      {subtitle && <p className="text-xs text-on-surface-variant mt-1">{subtitle}</p>}
    </div>
  )
}

function StatusBadge({ status, priority }) {
  const key = statusKey(status, priority)
  const className =
    STATUS_STYLES[key] ||
    'bg-surface-container-highest text-on-surface-variant border-outline-variant'

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${className}`}
    >
      {String(status || 'Sin estado').trim()}
    </span>
  )
}

function TableState({ text, colSpan = 7 }) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-lg text-center text-on-surface-variant">
        {text}
      </td>
    </tr>
  )
}
