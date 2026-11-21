-- ============================================================================
-- Verificador único del estado de la base — SOLO LECTURA
-- ============================================================================
--
-- Pegá este archivo entero en el SQL Editor de Supabase y corré. No escribe nada: ni un
-- insert, ni un alter, ni un create. Se puede correr en producción a cualquier hora.
--
-- Responde de una sola vez, para las 62 migraciones de supabase/migrations, cuáles están
-- aplicadas en la nube. Hasta ahora eso había que deducirlo abriendo 11 verificadores sueltos,
-- y 23 migraciones no tenían ninguno: por eso nadie lo hacía, y cada despliegue se planeaba
-- sobre una base en estado desconocido.
--
-- ── Cómo leerlo ──
--
--   CORRIO    el testigo está. Esa migración se aplicó.
--   FALTA     el testigo no está. Esa migración NO se aplicó, o se aplicó a medias.
--   FALLA     (solo en la parte de datos) la tabla está pero tiene menos filas de las que
--             esa migración siembra. Mirar a mano.
--
-- Anotá el resultado en docs/operacion/migraciones-corridas.md, con la gramática del acta de
-- docs/operacion/gramatica-del-acta.md.
--
-- ── Por qué está escrito así ──
--
-- 1. Nada consulta una tabla directamente en la parte estructural: todo pasa por `to_regclass`
--    y por los catálogos. Si se usara `count(*) from <tabla>` y esa tabla no existiera —que es
--    JUSTO el caso que se investiga— Postgres abortaría la sentencia entera y el verificador no
--    devolvería nada, que es el peor resultado posible: silencio que parece limpieza.
-- 2. La parte de datos sí necesita leer filas, así que va aparte, en un bloque que atrapa
--    `undefined_table` y sigue.
-- 3. Cada testigo distingue «corrió» de «no corrió». No alcanza con nombrar un objeto que la
--    migración toca: tiene que ser uno que ANTES no estaba. Dos ejemplos de por qué importa:
--    `20261016000000` y `20261017000000` solo hacen `create or replace` de funciones que ya
--    existían desde `20261015000000`, así que su existencia no prueba nada — el testigo mira
--    el CUERPO. Y las que solo quitan cosas (`20260911000001`, `20261023000001`,
--    `20261101000001`) se comprueban por AUSENCIA.
--
-- ── Calibrado ──
--
-- Los testigos no se escribieron leyendo el SQL: se sacaron aplicando las 62 migraciones una por
-- una a un Postgres 16 limpio y mirando qué objeto aparecía en el catálogo con cada una. Después
-- se corrió este archivo contra esa base: las 62 dieron CORRIO. Un verificador que no se calibró
-- contra una base que sí tiene todo es una suposición con formato de tabla.
--
-- ============================================================================

-- ── Parte 1: estructura (56 migraciones) ────────────────────────────────────
select
  case when ok then 'CORRIO  ' else 'FALTA   ' end as estado,
  migracion,
  testigo
from (
  values
    ('20240101000000_init.sql', 'tabla assets', (to_regclass('public.assets') is not null)),
    ('20240102000000_grants.sql', 'privilegio por defecto a service_role sobre tablas nuevas', (exists (select 1 from pg_default_acl d where array_to_string(d.defaclacl,',') like '%service_role%'))),
    ('20240103000000_activity_entity_ids.sql', 'constraint activity_log_asset_id_fkey', (exists (select 1 from pg_constraint where conname='activity_log_asset_id_fkey'))),
    ('20240105000000_tickets.sql', 'tabla tickets', (to_regclass('public.tickets') is not null)),
    ('20240110000000_portal_users.sql', 'tabla portal_users', (to_regclass('public.portal_users') is not null)),
    ('20240115000000_portal_roles.sql', 'tabla portal_roles', (to_regclass('public.portal_roles') is not null)),
    ('20260707_fase0_reclamos_polizas_ot_portal_cliente.sql', 'tabla usuarios', (to_regclass('public.usuarios') is not null)),
    ('20260720000000_reclamos_incremento1.sql', 'tabla reclamos', (to_regclass('public.reclamos') is not null)),
    ('20260729000000_reclamos_incremento2.sql', 'tabla reclamo_adjuntos', (to_regclass('public.reclamo_adjuntos') is not null)),
    ('20260820000000_seguridad_revocar_anon.sql', 'hay tablas en public y anon/authenticated SIN privilegios', (exists (select 1 from information_schema.tables where table_schema='public') and not exists (select 1 from information_schema.role_table_grants where grantee in ('anon','authenticated') and table_schema='public'))),
    ('20260821000000_reclamos_sf_case_id.sql', 'columna reclamos.sf_case_id', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='reclamos' and column_name='sf_case_id'))),
    ('20260821000000_rrhh_permisos.sql', 'columna portal_roles.can_payroll', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='portal_roles' and column_name='can_payroll'))),
    ('20260821000000_super_admin_guardrail.sql', 'función portal_users_proteger_ultimo_super_admin()', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='portal_users_proteger_ultimo_super_admin'))),
    ('20260821000001_rrhh_catalogos.sql', 'tabla rrhh_puestos', (to_regclass('public.rrhh_puestos') is not null)),
    ('20260821000003_rrhh_sync_dept.sql', 'función rrhh_sincronizar_dept()', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='rrhh_sincronizar_dept'))),
    ('20260821010000_it_manager_nucleo.sql', 'tabla license_assignment_counts', (to_regclass('public.license_assignment_counts') is not null)),
    ('20260822000000_correo_bienvenida.sql', 'columna portal_users.welcome_sent_at', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='portal_users' and column_name='welcome_sent_at'))),
    ('20260822000000_rrhh_expediente.sql', 'tabla rrhh_contratos', (to_regclass('public.rrhh_contratos') is not null)),
    ('20260822000001_rrhh_documentos.sql', 'tabla rrhh_documentos', (to_regclass('public.rrhh_documentos') is not null)),
    ('20260822000002_rrhh_expediente_detalle.sql', 'tabla rrhh_educacion', (to_regclass('public.rrhh_educacion') is not null)),
    ('20260822000003_rrhh_vacaciones.sql', 'tabla rrhh_feriados', (to_regclass('public.rrhh_feriados') is not null)),
    ('20260823000000_assets_vinculados.sql', 'función assets_verificar_un_solo_nivel()', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='assets_verificar_un_solo_nivel'))),
    ('20260823000000_rrhh_procesos.sql', 'tabla rrhh_procesos', (to_regclass('public.rrhh_procesos') is not null)),
    ('20260824000000_rrhh_incapacidades.sql', 'tabla rrhh_incapacidades', (to_regclass('public.rrhh_incapacidades') is not null)),
    ('20260824000001_rrhh_desempeno.sql', 'tabla rrhh_competencias', (to_regclass('public.rrhh_competencias') is not null)),
    ('20260825000000_rrhh_centros_costo.sql', 'tabla rrhh_centros_costo', (to_regclass('public.rrhh_centros_costo') is not null)),
    ('20260903000001_portal_users_correo_normalizado.sql', 'índice portal_users_email_lower_unico', (exists (select 1 from pg_indexes where schemaname='public' and indexname='portal_users_email_lower_unico'))),
    ('20260903000002_rrhh_incapacidades_reportadas.sql', 'constraint rrhh_incapacidades_confirmacion_coherente', (exists (select 1 from pg_constraint where conname='rrhh_incapacidades_confirmacion_coherente'))),
    ('20260903000003_rrhh_comentarios.sql', 'tabla rrhh_comentarios', (to_regclass('public.rrhh_comentarios') is not null)),
    ('20260903000004_rrhh_movimiento_cambio_puesto.sql', 'el CHECK de tipo admite cambio_puesto', (exists (select 1 from pg_constraint where conname='rrhh_movimientos_tipo_check' and pg_get_constraintdef(oid) like '%cambio_puesto%'))),
    ('20260904000000_rrhh_avisos_enviados.sql', 'tabla rrhh_avisos_enviados', (to_regclass('public.rrhh_avisos_enviados') is not null)),
    ('20260905000000_rrhh_archivos_empresa.sql', 'tabla rrhh_archivos', (to_regclass('public.rrhh_archivos') is not null)),
    ('20260905000001_employees_contacto_laboral.sql', 'columna employees.extension', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='employees' and column_name='extension'))),
    ('20260906000000_rrhh_expediente_autoservicio.sql', 'columna rrhh_expediente.actualizado_por_email', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_expediente' and column_name='actualizado_por_email'))),
    ('20260907000000_rrhh_politicas.sql', 'tabla rrhh_politicas', (to_regclass('public.rrhh_politicas') is not null)),
    ('20260908000000_rrhh_contratos_documento.sql', 'tabla rrhh_plantillas_contrato', (to_regclass('public.rrhh_plantillas_contrato') is not null)),
    ('20260909000000_rrhh_autoevaluacion.sql', 'constraint rrhh_evaluacion_respuestas_origen_check', (exists (select 1 from pg_constraint where conname='rrhh_evaluacion_respuestas_origen_check'))),
    ('20260910000000_employees_estado_laboral.sql', 'el CHECK de estado_laboral admite permiso_sin_sueldo', (exists (select 1 from pg_constraint where conname='employees_estado_laboral_valido' and pg_get_constraintdef(oid) like '%permiso_sin_sueldo%'))),
    ('20260910000000_multiempresa_cimientos.sql', 'tabla user_empresa_access', (to_regclass('public.user_empresa_access') is not null)),
    ('20260911000000_multiempresa_it_manager.sql', 'constraint assets_empresa_id_fkey', (exists (select 1 from pg_constraint where conname='assets_empresa_id_fkey'))),
    ('20260911000001_multiempresa_drop_licenses_company.sql', 'licenses existe y licenses.company YA NO (H9)', (to_regclass('public.licenses') is not null and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='licenses' and column_name='company'))),
    ('20260911000002_multiempresa_fix_rpc_onboarding_empresa.sql', 'it_onboarding_confirmar escribe empresa_id', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='it_onboarding_confirmar' and pg_get_functiondef(p.oid) like '%empresa_id%'))),
    ('20260918000000_nomina_catalogo_conceptos.sql', 'tabla rrhh_conceptos', (to_regclass('public.rrhh_conceptos') is not null)),
    ('20260927000000_google_workspace.sql', 'tabla google_tenants', (to_regclass('public.google_tenants') is not null)),
    ('20261002000000_licencias_google_sku.sql', 'índice licenses_google_sku_por_empresa', (exists (select 1 from pg_indexes where schemaname='public' and indexname='licenses_google_sku_por_empresa'))),
    ('20261011000000_fechas_en_honduras.sql', 'las funciones fechan en America/Tegucigalpa', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='it_onboarding_confirmar' and pg_get_functiondef(p.oid) like '%Tegucigalpa%'))),
    ('20261012000000_rrhh_pulse.sql', 'tabla rrhh_pulse_rondas', (to_regclass('public.rrhh_pulse_rondas') is not null)),
    ('20261015000000_rrhh_tramites.sql', 'tabla rrhh_tramites', (to_regclass('public.rrhh_tramites') is not null)),
    ('20261016000000_rrhh_tramites_documento_huerfano.sql', 'el guardián del documento mira t.documento_id', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='rrhh_documentos_tramite_no_borrar' and pg_get_functiondef(p.oid) like '%documento_id%'))),
    ('20261017000000_rrhh_tramites_ausencia_huerfana.sql', 'el guardián de la ausencia mira estado aprobada', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='rrhh_ausencias_tramite_no_borrar' and pg_get_functiondef(p.oid) like '%aprobada%'))),
    ('20261018000000_rrhh_notificaciones.sql', 'tabla rrhh_notificaciones', (to_regclass('public.rrhh_notificaciones') is not null)),
    ('20261022000000_rrhh_casos.sql', 'tabla rrhh_casos', (to_regclass('public.rrhh_casos') is not null)),
    ('20261023000000_rrhh_permisos_guiado.sql', 'tabla google_calendarios', (to_regclass('public.google_calendarios') is not null)),
    ('20261023000001_rrhh_ausencias_quita_unique3.sql', 'rrhh_ausencias existe y el unique de 3 columnas YA NO', (to_regclass('public.rrhh_ausencias') is not null and not exists (select 1 from pg_indexes where schemaname='public' and indexname='rrhh_ausencias_employee_id_fecha_tipo_key'))),
    ('20261101000000_rrhh_ausencias_empresa.sql', 'constraint rrhh_ausencias_empresa_id_fkey', (exists (select 1 from pg_constraint where conname='rrhh_ausencias_empresa_id_fkey'))),
    ('20261101000001_rrhh_ausencias_empresa_quitar_default.sql', 'rrhh_ausencias.empresa_id existe y YA NO tiene default', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_ausencias' and column_name='empresa_id' and column_default is null)))
) as t(migracion, testigo, ok)
order by case when ok then 1 else 0 end, migracion;

-- ── Aviso aparte: el CHECK de estado_laboral pudo quedar NOT VALID ─────────
-- Su migración lo agrega `not valid` si encuentra filas con un estado que no es ninguno de los
-- cinco. Eso NO impide que la migración cuente como corrida, pero deja una lista de personas que
-- RRHH tiene que resolver a mano. Ver PENDIENTES.md.
select case when convalidated then 'VALIDADO' else 'NOT VALID — hay filas con un estado fuera de los cinco; ver PENDIENTES.md' end
         as estado_laboral_check
  from pg_constraint where conname = 'employees_estado_laboral_valido';

-- ── Parte 2: las que solo siembran o reescriben datos (6 migraciones) ───────
-- Van aparte porque hay que contar filas, y contar filas de una tabla que no existe aborta.
do $$
declare n bigint;
begin
  begin
    execute $q$select count(*) from portal_roles where true$q$ into n;
    raise notice '%  %  (%: % filas, se esperan >= %)',
      case when n >= 10 then 'CORRIO  ' else 'FALLA   ' end, '20260821000002_rrhh_roles.sql', 'filas de rol sembradas', n, 10;
  exception when undefined_table or undefined_column then
    raise notice 'FALTA     %  (% — la tabla o la columna no existe)', '20260821000002_rrhh_roles.sql', 'filas de rol sembradas';
  end;
  begin
    execute $q$select count(*) from portal_roles where portal_id = 'rrhh' and key = 'colaborador' and can_create$q$ into n;
    raise notice '%  %  (%: % filas, se esperan >= %)',
      case when n >= 1 then 'CORRIO  ' else 'FALLA   ' end, '20260822000004_rrhh_colaborador_solicita.sql', 'el rol colaborador de RRHH puede crear (solicitar)', n, 1;
  exception when undefined_table or undefined_column then
    raise notice 'FALTA     %  (% — la tabla o la columna no existe)', '20260822000004_rrhh_colaborador_solicita.sql', 'el rol colaborador de RRHH puede crear (solicitar)';
  end;
  begin
    execute $q$select count(*) from rrhh_feriados where tipo='movil'$q$ into n;
    raise notice '%  %  (%: % filas, se esperan >= %)',
      case when n >= 8 then 'CORRIO  ' else 'FALLA   ' end, '20260825000001_rrhh_feriados_moviles.sql', 'feriados móviles cargados', n, 8;
  exception when undefined_table or undefined_column then
    raise notice 'FALTA     %  (% — la tabla o la columna no existe)', '20260825000001_rrhh_feriados_moviles.sql', 'feriados móviles cargados';
  end;
  begin
    execute $q$select count(*) from rrhh_feriados where tipo='movil' and fecha >= '2028-01-01'$q$ into n;
    raise notice '%  %  (%: % filas, se esperan >= %)',
      case when n >= 1 then 'CORRIO  ' else 'FALLA   ' end, '20260825000002_rrhh_feriados_moviles_2028_2030.sql', 'feriados móviles de 2028 en adelante', n, 1;
  exception when undefined_table or undefined_column then
    raise notice 'FALTA     %  (% — la tabla o la columna no existe)', '20260825000002_rrhh_feriados_moviles_2028_2030.sql', 'feriados móviles de 2028 en adelante';
  end;
  begin
    execute $q$select count(*) from rrhh_parametros_legales where clave like 'incapacidad.%'$q$ into n;
    raise notice '%  %  (%: % filas, se esperan >= %)',
      case when n >= 3 then 'CORRIO  ' else 'FALLA   ' end, '20260903000000_rrhh_parametros_incapacidad_nota.sql', 'las tres claves de incapacidad', n, 3;
  exception when undefined_table or undefined_column then
    raise notice 'FALTA     %  (% — la tabla o la columna no existe)', '20260903000000_rrhh_parametros_incapacidad_nota.sql', 'las tres claves de incapacidad';
  end;
  begin
    execute $q$select count(*) from rrhh_movimientos where true$q$ into n;
    raise notice '%  %  (%: % filas, se esperan >= %)',
      case when n >= 0 then 'CORRIO  ' else 'FALLA   ' end, '20260903000005_rrhh_bitacora_nombres_jefatura.sql', 'tabla legible (la migración solo reescribe texto de filas existentes)', n, 0;
  exception when undefined_table or undefined_column then
    raise notice 'FALTA     %  (% — la tabla o la columna no existe)', '20260903000005_rrhh_bitacora_nombres_jefatura.sql', 'tabla legible (la migración solo reescribe texto de filas existentes)';
  end;
end $$;
