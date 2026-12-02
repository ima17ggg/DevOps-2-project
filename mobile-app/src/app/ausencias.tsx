import React, { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { useRouter } from 'expo-router'
import { getEmployeeSession, getExpressBaseUrl } from '../services/rtlsClient'

interface AbsenceItem {
  id_incidencia: number
  folio: string
  tipo: string
  categoria: string
  causa: string
  fecha: string
  fecha_ausencia: string
  estado: string
  descripcion: string
  notas_supervisor?: string
}

const CAUSES = [
  'Enfermedad / Cita médica',
  'Emergencia familiar / personal',
  'Problema de transporte',
  'Permiso personal programado',
  'Otra causa',
]

function formatLocalIsoDate(offsetDays = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getStatusColors(estado: string) {
  const lower = String(estado || '').toLowerCase()
  if (lower.includes('aprobad') || lower.includes('justificad')) {
    if (!lower.includes('injustificad')) {
      return { bg: '#ecfdf3', text: '#166534', border: '#bbf7d0' }
    }
  }
  if (lower.includes('rechazad') || lower.includes('injustificad')) {
    return { bg: '#fef2f2', text: '#b91c1c', border: '#fecaca' }
  }
  return { bg: '#fff7ed', text: '#9a3412', border: '#fed7aa' }
}

export default function AusenciasScreen() {
  const router = useRouter()
  const session = getEmployeeSession()

  const todayIso = formatLocalIsoDate(0)
  const tomorrowIso = formatLocalIsoDate(1)

  const [fechaAusencia, setFechaAusencia] = useState<string>(todayIso)
  const [causa, setCausa] = useState<string>(CAUSES[0])
  const [motivo, setMotivo] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)

  const [history, setHistory] = useState<AbsenceItem[]>([])
  const [loadingHistory, setLoadingHistory] = useState(true)

  const fetchMyAbsences = useCallback(async () => {
    if (!session) return
    setLoadingHistory(true)
    try {
      const res = await fetch(`${getExpressBaseUrl()}/reportes/mis-ausencias`, {
        headers: {
          Authorization: `Bearer ${session.token}`,
        },
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success && Array.isArray(json.data?.ausencias)) {
        setHistory(json.data.ausencias)
      }
    } catch {
      // Mantener lista previa si falla temporalmente la red
    } finally {
      setLoadingHistory(false)
    }
  }, [session])

  useEffect(() => {
    fetchMyAbsences()
  }, [fetchMyAbsences])

  if (!session) {
    return (
      <View style={styles.center}>
        <Text style={styles.emptyText}>Tu sesión expiró.</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace('/login')}>
          <Text style={styles.primaryBtnText}>Volver al Login</Text>
        </TouchableOpacity>
      </View>
    )
  }

  const handleSubmit = async () => {
    const cleanDate = fechaAusencia.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      Alert.alert('Fecha inválida', 'Ingresa la fecha en formato YYYY-MM-DD (ej. 2026-12-02).')
      return
    }
    if (!motivo.trim()) {
      Alert.alert('Motivo requerido', 'Explica brevemente el motivo por el cual solicitas faltar.')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch(`${getExpressBaseUrl()}/reportes/solicitud-ausencia`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          id_empleado: session.employee.id_empleado,
          fecha_ausencia: cleanDate,
          causa,
          motivo: motivo.trim(),
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        Alert.alert('No se pudo enviar', json?.error || 'Error al registrar tu solicitud.')
        return
      }

      setMotivo('')
      Alert.alert(
        'Solicitud enviada',
        'Tu reporte de ausencia quedó en estado Pendiente. Tu supervisor podrá aprobarlo desde la PC.'
      )
      fetchMyAbsences()
    } catch {
      Alert.alert('Error de red', 'No se pudo conectar con el servidor.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Formulario de Solicitud de Ausencia */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Solicitar Permiso / Reportar Ausencia</Text>
        <Text style={styles.cardSub}>
          {session.employee.name} · {session.employee.plant}
        </Text>

        <Text style={styles.label}>Fecha en la que faltarás</Text>
        <View style={styles.quickDatesRow}>
          <TouchableOpacity
            style={[
              styles.dateChip,
              fechaAusencia === todayIso && styles.dateChipActive,
            ]}
            onPress={() => setFechaAusencia(todayIso)}
          >
            <Text
              style={[
                styles.dateChipText,
                fechaAusencia === todayIso && styles.dateChipTextActive,
              ]}
            >
              Hoy ({todayIso.slice(5)})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.dateChip,
              fechaAusencia === tomorrowIso && styles.dateChipActive,
            ]}
            onPress={() => setFechaAusencia(tomorrowIso)}
          >
            <Text
              style={[
                styles.dateChipText,
                fechaAusencia === tomorrowIso && styles.dateChipTextActive,
              ]}
            >
              Mañana ({tomorrowIso.slice(5)})
            </Text>
          </TouchableOpacity>
        </View>

        <TextInput
          style={styles.input}
          value={fechaAusencia}
          onChangeText={setFechaAusencia}
          placeholder="YYYY-MM-DD"
          placeholderTextColor="#9aa0a6"
          autoCapitalize="none"
        />

        <Text style={styles.label}>Causa de la ausencia</Text>
        <View style={styles.causesWrap}>
          {CAUSES.map((item) => {
            const active = causa === item
            return (
              <TouchableOpacity
                key={item}
                style={[styles.causeChip, active && styles.causeChipActive]}
                onPress={() => setCausa(item)}
              >
                <Text style={[styles.causeChipText, active && styles.causeChipTextActive]}>
                  {item}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>

        <Text style={styles.label}>Motivo / Explicación para el supervisor</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={motivo}
          onChangeText={setMotivo}
          placeholder="Describe por qué necesitas ausentarte de tu turno..."
          placeholderTextColor="#9aa0a6"
          multiline
          numberOfLines={3}
        />

        <TouchableOpacity
          style={[styles.primaryBtn, submitting && { opacity: 0.65 }]}
          onPress={handleSubmit}
          disabled={submitting}
        >
          {submitting ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.primaryBtnText}>Enviar Solicitud de Ausencia</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Estado de Solicitudes y Reportes */}
      <View style={styles.card}>
        <View style={styles.historyHeader}>
          <Text style={styles.cardTitle}>Mis Solicitudes y Faltas</Text>
          <TouchableOpacity style={styles.refreshBtn} onPress={fetchMyAbsences}>
            <Text style={styles.refreshBtnText}>Actualizar</Text>
          </TouchableOpacity>
        </View>

        {loadingHistory ? (
          <ActivityIndicator color="#041632" style={{ marginVertical: 16 }} />
        ) : history.length === 0 ? (
          <Text style={styles.emptyText}>Aún no tienes solicitudes ni faltas registradas.</Text>
        ) : (
          history.map((item) => {
            const palette = getStatusColors(item.estado)
            const isApproved = String(item.estado).toLowerCase() === 'aprobada'
            return (
              <View key={item.id_incidencia} style={styles.historyItem}>
                <View style={styles.historyTopRow}>
                  <Text style={styles.historyDate}>
                    Turno: {item.fecha_ausencia || item.fecha}
                  </Text>
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor: palette.bg,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: palette.text }]}>
                      {item.estado.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Text style={styles.historyType}>
                  {item.tipo} · {item.causa}
                </Text>

                {item.descripcion ? (
                  <Text style={styles.historyDesc}>{item.descripcion}</Text>
                ) : null}

                {isApproved && (
                  <Text style={styles.approvedHint}>
                    ✓ Ausencia autorizada por supervisión: sí puedes faltar en esta fecha.
                  </Text>
                )}

                {item.notas_supervisor ? (
                  <View style={styles.supervisorNoteBox}>
                    <Text style={styles.supervisorNoteLabel}>Respuesta del supervisor:</Text>
                    <Text style={styles.supervisorNoteText}>{item.notas_supervisor}</Text>
                  </View>
                ) : null}
              </View>
            )
          })
        )}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f4f6f9',
  },
  content: {
    padding: 16,
    paddingBottom: 36,
    gap: 16,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#f4f6f9',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#041632',
  },
  cardSub: {
    fontSize: 12,
    color: '#5f6368',
    marginTop: 2,
    marginBottom: 14,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#041632',
    marginBottom: 6,
    marginTop: 10,
  },
  quickDatesRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  dateChip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d0d7de',
    backgroundColor: '#f8fafc',
  },
  dateChipActive: {
    backgroundColor: '#041632',
    borderColor: '#041632',
  },
  dateChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3c4043',
  },
  dateChipTextActive: {
    color: '#ffffff',
  },
  input: {
    borderWidth: 1,
    borderColor: '#d0d7de',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#041632',
    backgroundColor: '#f8fafc',
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  causesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  causeChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#d0d7de',
    backgroundColor: '#ffffff',
  },
  causeChipActive: {
    backgroundColor: '#fff3e0',
    borderColor: '#fc820c',
  },
  causeChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#44474d',
  },
  causeChipTextActive: {
    color: '#964900',
    fontWeight: '800',
  },
  primaryBtn: {
    backgroundColor: '#fc820c',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 14,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  refreshBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#041632',
  },
  refreshBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#041632',
  },
  historyItem: {
    borderWidth: 1,
    borderColor: '#e8eaed',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#f8fafc',
  },
  historyTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  historyDate: {
    fontSize: 13,
    fontWeight: '800',
    color: '#041632',
  },
  badge: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  historyType: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3c4043',
    marginBottom: 4,
  },
  historyDesc: {
    fontSize: 12,
    color: '#5f6368',
  },
  approvedHint: {
    marginTop: 6,
    fontSize: 11,
    fontWeight: '700',
    color: '#166534',
  },
  supervisorNoteBox: {
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#e0e3e5',
  },
  supervisorNoteLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#041632',
  },
  supervisorNoteText: {
    fontSize: 12,
    color: '#3c4043',
    marginTop: 1,
  },
  emptyText: {
    fontSize: 13,
    color: '#5f6368',
    marginVertical: 8,
  },
})
