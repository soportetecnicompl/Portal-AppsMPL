-- Reverso de 20261229000001_rrhh_creditos_vacaciones.sql
-- BORRA los días por compensación registrados. Antes de correrlo, desplegar el código anterior: el
-- actual lee la tabla para calcular cualquier saldo.
begin;

drop table if exists rrhh_creditos_vacaciones;
drop function if exists rrhh_creditos_solo_avanza();

delete from rrhh_notificaciones where tipo in ('credito_nuevo', 'credito_resuelto', 'credito_propio', 'alerta_vacaciones');
alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check (
  tipo in ('solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta',
           'tramite_nuevo', 'tramite_resuelto', 'caso_novedad', 'solicitud_paso_rrhh', 'salida_registrada')
);

commit;
