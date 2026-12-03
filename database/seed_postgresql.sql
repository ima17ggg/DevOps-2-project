-- =============================================================================
-- Datos semilla iniciales (Idempotentes)
-- Proyecto: Hackatec 2026
-- =============================================================================

BEGIN;

-- 1. Roles base del sistema
INSERT INTO public.roles (id_rol, nombre, descripcion) VALUES
  (1, 'Empleado', 'Empleado Operativo'),
  (2, 'Supervisor', 'Supervisor de Planta'),
  (3, 'Administrador', 'Administrador del Sistema')
ON CONFLICT DO NOTHING;

-- 2. Cliente y Planta por defecto (coordenadas sincronizadas con geocerca RTLS)
INSERT INTO public.clientes (id_cliente, nombre_empresa, correo, activo) VALUES
  (1, 'Hackatec Industrial', 'contacto@hackatec.com', true)
ON CONFLICT (id_cliente) DO NOTHING;

INSERT INTO public.plantas (
  id_planta, nombre, nombre_planta, ubicacion, id_cliente, latitud, longitud, radio_metros, activa
) VALUES (
  1, 'Planta Central', 'Planta Central', 'Saltillo, Coahuila', 1, 25.442251, -100.993114, 150, true
)
ON CONFLICT (id_planta) DO NOTHING;

-- 3. Usuario administrador inicial para acceso inmediato en entorno local / contenedor
INSERT INTO public.usuarios (email, "Password", id_rol, activo) VALUES
  ('admin@hackatec.com', 'admin123', 3, true)
ON CONFLICT (email) DO NOTHING;

-- 4. Sincronizar secuencias de identidad
SELECT setval(pg_get_serial_sequence('public.roles', 'id_rol'), COALESCE((SELECT MAX(id_rol) FROM public.roles), 1), true);
SELECT setval(pg_get_serial_sequence('public.clientes', 'id_cliente'), COALESCE((SELECT MAX(id_cliente) FROM public.clientes), 1), true);
SELECT setval(pg_get_serial_sequence('public.plantas', 'id_planta'), COALESCE((SELECT MAX(id_planta) FROM public.plantas), 1), true);

COMMIT;
