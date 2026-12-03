import cron from 'node-cron';
import crypto from 'crypto';
import { query, queryOne } from './db.js';

/**
 * Renueva los códigos QR de todos los empleados activos.
 * Formato: EMP-{uuid}-YYYY-MM-DD
 */
export async function renewAllQrCodes() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

  let empleados;
  try {
    empleados = await query('SELECT id_empleado FROM public.empleados WHERE "Is_active" = $1', ['Activo']);
  } catch (fetchError) {
    console.error('[QR-Scheduler] Error al consultar empleados:', fetchError.message);
    return;
  }

  if (!empleados || empleados.length === 0) {
    console.log('[QR-Scheduler] No hay empleados activos para renovar QR.');
    return;
  }

  let updated = 0;
  let failed = 0;

  for (const emp of empleados) {
    const newQr = `EMP-${crypto.randomUUID()}-${today}`;

    try {
      await query('UPDATE public.empleados SET qr_code = $1 WHERE id_empleado = $2', [newQr, emp.id_empleado]);
      updated++;
    } catch (updateError) {
      console.error(`[QR-Scheduler] Error renovando QR para empleado ${emp.id_empleado}:`, updateError.message);
      failed++;
    }
  }

  console.log(`[QR-Scheduler] Renovación completada: ${updated} actualizados, ${failed} fallidos.`);
}

/**
 * Inicia el cron job que renueva QR a medianoche (00:00) hora de México.
 */
export function startQrScheduler() {
  cron.schedule('0 0 * * *', async () => {
    console.log(`[QR-Scheduler] Iniciando renovación diaria de QR - ${new Date().toISOString()}`);
    await renewAllQrCodes();
  }, {
    timezone: 'America/Mexico_City',
  });

  console.log('[QR-Scheduler] ⏰ Cron programado: renovación de QR a las 00:00 (America/Mexico_City)');
}

export async function renewEmployeeQr(id_empleado) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const newQr = `EMP-${crypto.randomUUID()}-${today}`;

  return queryOne(
    `UPDATE public.empleados
     SET qr_code = $1
     WHERE id_empleado = $2 AND "Is_active" = 'Activo'
     RETURNING id_empleado, qr_code`,
    [newQr, id_empleado]
  );
}
