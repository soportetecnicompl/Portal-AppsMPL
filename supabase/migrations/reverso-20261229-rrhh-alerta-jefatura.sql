-- Reverso de 20261229000002_rrhh_alerta_jefatura.sql. Deja el CHECK como lo dejó 20261229000001.
begin;

delete from rrhh_politicas where clave = 'vacaciones.alerta_jefatura_dias';
delete from rrhh_notificaciones where tipo = 'alerta_vacaciones';

alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check (
  tipo in ('solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta',
           'tramite_nuevo', 'tramite_resuelto', 'caso_novedad', 'solicitud_paso_rrhh', 'salida_registrada',
           'credito_nuevo', 'credito_resuelto', 'credito_propio')
);

commit;
