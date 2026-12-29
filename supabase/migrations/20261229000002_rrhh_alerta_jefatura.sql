-- ============================================================
-- RRHH — alerta a la jefatura cuando alguien acumula muchos días de vacaciones
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES de desplegar el código y después de
-- 20261229000001.
-- Reverso: reverso-20261229-rrhh-alerta-jefatura.sql.
--
-- La política nace SIN VALOR: hasta que Recursos Humanos ponga el número en Catálogos, Políticas, no
-- se le avisa a nadie.

begin;

insert into rrhh_politicas (clave, valor, unidad, etiqueta, descripcion) values
  ('vacaciones.alerta_jefatura_dias', null, 'dias_habiles',
   'Avisar a la jefatura por vacaciones acumuladas',
   'Con cuántos días disponibles se le avisa a la jefatura de la persona para que organice su '
   'descanso. Cuentan los días por compensación. El aviso sale una vez por persona y año de '
   'servicio; si la persona no tiene jefatura con acceso al portal, le llega a Recursos Humanos. '
   'Vacío o en cero, no se avisa.')
on conflict (clave) do nothing;

alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check (
  tipo in ('solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta',
           'tramite_nuevo', 'tramite_resuelto', 'caso_novedad', 'solicitud_paso_rrhh', 'salida_registrada',
           'credito_nuevo', 'credito_resuelto', 'credito_propio', 'alerta_vacaciones')
);

commit;
