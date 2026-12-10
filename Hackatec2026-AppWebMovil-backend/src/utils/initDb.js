import { query } from './db.js';
import { hashPassword, isBcryptHash } from './security.js';

/**
 * Garantiza que existan los catálogos mínimos, el usuario administrador con hash bcrypt
 * y migra automáticamente cualquier contraseña heredada en texto plano a bcrypt.
 */
export async function ensureSeedData() {
  try {
    await query(`
      INSERT INTO public.roles (id_rol, nombre, descripcion) VALUES
        (1, 'Empleado', 'Empleado Operativo'),
        (2, 'Supervisor', 'Supervisor de Planta'),
        (3, 'Administrador', 'Administrador del Sistema')
      ON CONFLICT DO NOTHING;
    `);

    await query(`
      INSERT INTO public.clientes (id_cliente, nombre_empresa, correo, activo) VALUES
        (1, 'Hackatec Industrial', 'contacto@hackatec.com', true)
      ON CONFLICT (id_cliente) DO NOTHING;
    `);

    await query(`
      INSERT INTO public.plantas (
        id_planta, nombre, nombre_planta, ubicacion, id_cliente, latitud, longitud, radio_metros, activa
      ) VALUES (
        1, 'Planta Central', 'Planta Central', 'Saltillo, Coahuila', 1, 25.442251, -100.993114, 150, true
      )
      ON CONFLICT (id_planta) DO NOTHING;
    `);

    const adminPasswordHash = await hashPassword('admin123');
    await query(
      `INSERT INTO public.usuarios (email, "Password", id_rol, activo)
       VALUES ('admin@hackatec.com', $1, 3, true)
       ON CONFLICT (email) DO NOTHING;`,
      [adminPasswordHash]
    );

    // Migrar automáticamente contraseñas existentes que sigan en texto plano
    const users = await query(
      'SELECT id_usuario, "Password" FROM public.usuarios WHERE "Password" IS NOT NULL AND "Password" <> \'\''
    );

    let migratedCount = 0;
    for (const user of users) {
      if (!isBcryptHash(user.Password)) {
        const hashed = await hashPassword(String(user.Password), { skipMinLength: true });
        await query(
          'UPDATE public.usuarios SET "Password" = $1 WHERE id_usuario = $2',
          [hashed, user.id_usuario]
        );
        migratedCount++;
      }
    }

    if (migratedCount > 0) {
      console.log(`[DB-Bootstrap] 🔒 ${migratedCount} contraseña(s) migrada(s) de texto plano a bcrypt`);
    }

    await query(`
      SELECT setval(pg_get_serial_sequence('public.roles', 'id_rol'), COALESCE((SELECT MAX(id_rol) FROM public.roles), 1), true);
    `);
    await query(`
      SELECT setval(pg_get_serial_sequence('public.clientes', 'id_cliente'), COALESCE((SELECT MAX(id_cliente) FROM public.clientes), 1), true);
    `);
    await query(`
      SELECT setval(pg_get_serial_sequence('public.plantas', 'id_planta'), COALESCE((SELECT MAX(id_planta) FROM public.plantas), 1), true);
    `);

    console.log('[DB-Bootstrap] ✅ Catálogos base y usuario admin@hackatec.com verificados en PostgreSQL');
  } catch (err) {
    console.error('[DB-Bootstrap] Error verificando semillas iniciales:', err.message);
  }
}
