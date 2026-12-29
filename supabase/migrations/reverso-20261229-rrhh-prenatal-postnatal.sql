-- Reverso de 20261229000003_rrhh_prenatal_postnatal.sql
-- FALLA a propósito si ya hay casos prenatales o postnatales: reponer el CHECK los dejaría inválidos.
-- Solo borra los parámetros que siguen sin valor.
begin;

alter table rrhh_incapacidades drop constraint if exists rrhh_incapacidades_tipo_check;
alter table rrhh_incapacidades add constraint rrhh_incapacidades_tipo_check check (
  tipo in ('enfermedad', 'maternidad', 'riesgo_profesional')
);

delete from rrhh_parametros_legales
 where clave in ('incapacidad.prenatal.dias_patrono', 'incapacidad.postnatal.dias_patrono')
   and valor is null;

commit;
