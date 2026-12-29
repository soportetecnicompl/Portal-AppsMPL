-- ============================================================
-- RRHH — incapacidades: prenatal y postnatal
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES de desplegar el código.
-- Reverso: reverso-20261229-rrhh-prenatal-postnatal.sql.
--
-- Son dos incapacidades distintas, cada una con su boleta y su plazo. `maternidad` sigue en el CHECK
-- por los casos que ya la usan; el portal deja de ofrecerla en los nuevos.
--
-- Los parámetros se siembran SIN VALOR, como los otros tres: cuánto paga el patrono lo confirma
-- Recursos Humanos con la norma. Mientras sea nulo se registra el caso y se avisa, sin calcular.

begin;

alter table rrhh_incapacidades drop constraint if exists rrhh_incapacidades_tipo_check;
alter table rrhh_incapacidades add constraint rrhh_incapacidades_tipo_check check (
  tipo in ('enfermedad', 'prenatal', 'postnatal', 'maternidad', 'riesgo_profesional')
);

insert into rrhh_parametros_legales (clave, valor, unidad, vigente_desde, fuente, nota) values
  ('incapacidad.prenatal.dias_patrono', null, 'dias_calendario', date '2026-01-01', '',
   'PENDIENTE: lo confirma Recursos Humanos con la norma. En maternidad el patrono puede deber un complemento durante todo el periodo y no un numero de dias: no cargar 0 para decir que no se sabe.'),
  ('incapacidad.postnatal.dias_patrono', null, 'dias_calendario', date '2026-01-01', '',
   'PENDIENTE: lo confirma Recursos Humanos con la norma. En maternidad el patrono puede deber un complemento durante todo el periodo y no un numero de dias: no cargar 0 para decir que no se sabe.')
on conflict (clave, vigente_desde) do nothing;

commit;
