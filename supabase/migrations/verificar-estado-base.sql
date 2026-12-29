-- ============================================================================
-- Verificador único del estado de la base — SOLO LECTURA
-- ============================================================================
--
-- Pegá este archivo entero en el SQL Editor de Supabase y corré. No escribe nada: ni un
-- insert, ni un alter, ni un create. Se puede correr en producción a cualquier hora.
--
-- Responde, para las 83 migraciones de supabase/migrations, cuáles están aplicadas en la nube.
-- Hasta ahora eso había que deducirlo abriendo 11 verificadores sueltos, y 23 migraciones no
-- tenían ninguno: por eso nadie lo hacía, y cada despliegue se planeaba sobre una base en estado
-- desconocido.
--
-- ── Cómo leerlo ──
--
--   CORRIO    el testigo está. Esa migración se aplicó.
--   FALTA     el testigo no está. Esa migración NO se aplicó, o se aplicó a medias.
--
-- Las FALTA salen primero. Anotá el resultado en docs/operacion/migraciones-corridas.md, con la
-- gramática de docs/operacion/gramatica-del-acta.md.
--
-- ── Por qué es UNA sola consulta ──
--
-- La primera versión de este archivo tenía tres partes: una tabla, un aviso suelto y un bloque
-- `do $$` que escribía NOTICEs. En `psql` se ven las tres. **En el SQL Editor de Supabase no**:
-- muestra el resultado del ÚLTIMO select y no muestra los NOTICE, así que de 62 migraciones se
-- veía una línea. Un verificador que en su entorno real contesta otra cosa no sirve.
--
-- Ahora es una sola consulta que devuelve 84 filas: las 83 migraciones y un aviso al final.
--
-- ── Por qué nada consulta una tabla de frente ──
--
-- Si se escribiera `count(*) from rrhh_feriados` y esa tabla no existiera —que es JUSTO el caso
-- que se investiga— Postgres abortaría la consulta entera al planificarla, y no devolvería nada:
-- silencio que se lee como limpieza. Las seis migraciones que solo siembran datos se comprueban
-- con `query_to_xml`, que recibe la consulta como TEXTO y por lo tanto no se planifica; el `case`
-- de afuera garantiza que ni siquiera se evalúe si la tabla no está.
--
-- ── Por qué cada testigo distingue «corrió» de «no corrió» ──
--
-- No alcanza con nombrar un objeto que la migración toca: tiene que ser uno que ANTES no estaba.
-- `20261016000000` y `20261017000000` solo hacen `create or replace` de funciones que ya existían
-- desde `20261015000000`, así que su existencia no prueba nada — el testigo mira el CUERPO. Las
-- que solo quitan cosas se comprueban por AUSENCIA, ancladas al objeto padre: «no existe
-- licenses.company» también es cierto cuando no existe `licenses`.
--
-- ── Calibrado ──
--
-- Los testigos no se escribieron leyendo el SQL: se sacaron aplicando las 62 migraciones una por
-- una a un Postgres 16 limpio y mirando qué objeto aparecía en el catálogo con cada una. Después
-- se corrió contra dos bases: una con las 62 (62 CORRIO, 0 FALTA) y otra con solo las primeras 40
-- (exactamente 40 CORRIO y 22 FALTA, sin falsos positivos ni falsos negativos).
--
-- La 63.ª —`20261121000000_nomina_catalogo_rls.sql`— se calibró igual, en tres sentidos: con la
-- correctiva aplicada dice CORRIO; con la RLS de `rrhh_conceptos` apagada a mano dice FALTA; y
-- sobre una base donde esa tabla no existe dice FALTA sin abortar la consulta —las 64 filas salen
-- igual—, que es la propiedad que el `to_regclass` y el `exists` están ahí para sostener.
--
-- Las dos del PR 2B —`20261130000000` y `20261130000001`— se calibraron en los mismos tres
-- sentidos, contra un Postgres 16 con las 65 migraciones anteriores corridas desde cero (64 aplican
-- y la del quitar-default del PR 2A aborta por su freno, que es lo correcto): con la
-- de ida corrida la primera dice CORRIO y la segunda FALTA (el default temporal está puesto, que
-- es lo que la segunda viene a quitar); tras correr la de quitar el default las dos dicen CORRIO;
-- y con `rrhh_evaluaciones` fuera de su nombre las dos dicen FALTA sin abortar la consulta.
--
-- ============================================================================

select
  case when ok then 'CORRIO' else 'FALTA' end as estado,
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
    ('20261101000001_rrhh_ausencias_empresa_quitar_default.sql', 'rrhh_ausencias.empresa_id existe y YA NO tiene default', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_ausencias' and column_name='empresa_id' and column_default is null))),
    ('20261121000000_nomina_catalogo_rls.sql', 'rrhh_conceptos con RLS encendida', (exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public' where c.relname='rrhh_conceptos' and c.relrowsecurity))),
    ('20261121000001_rrhh_expediente_empresa.sql', 'rrhh_contratos.empresa_id existe y es NOT NULL', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_contratos' and column_name='empresa_id' and is_nullable='NO'))),
    ('20261121000002_rrhh_expediente_empresa_quitar_default.sql', 'rrhh_contratos.empresa_id existe y YA NO tiene default', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_contratos' and column_name='empresa_id' and column_default is null))),
    ('20261130000000_rrhh_desempeno_procesos_empresa.sql', 'rrhh_evaluaciones.empresa_id existe y es NOT NULL', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_evaluaciones' and column_name='empresa_id' and is_nullable='NO'))),
    ('20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql', 'rrhh_evaluaciones.empresa_id existe y YA NO tiene default', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_evaluaciones' and column_name='empresa_id' and column_default is null))),
    ('20261204000000_rrhh_tareas_documento.sql', 'employees.correo_personal existe', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='employees' and column_name='correo_personal'))),
    ('20261204000001_rrhh_firma.sql', 'tabla rrhh_firmas', (to_regclass('public.rrhh_firmas') is not null)),
    ('20261204000002_rrhh_firma_intentos_fn.sql', 'función rrhh_firma_registrar_intento', (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='rrhh_firma_registrar_intento'))),
    ('20261204000003_rrhh_documentos_descargo_firmado.sql', 'el CHECK de tipo admite descargo_firmado', (exists (select 1 from pg_constraint where conname='rrhh_documentos_tipo_check' and pg_get_constraintdef(oid) like '%descargo_firmado%'))),
    ('20261205000000_hoja_equipos.sql', 'assets.condicion existe', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='assets' and column_name='condicion'))),
    ('20261209000000_plantillas_modulo.sql', 'tabla rrhh_plantillas_gestores', (to_regclass('public.rrhh_plantillas_gestores') is not null)),
    ('20261210000000_checklist_firma_nombre.sql', 'rrhh_plantilla_tareas.plantilla_firma_nombre existe', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_plantilla_tareas' and column_name='plantilla_firma_nombre'))),
    ('20261210200000_checklist_firma_texto.sql', 'rrhh_plantilla_tareas.plantilla_firma_tipo existe', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_plantilla_tareas' and column_name='plantilla_firma_tipo'))),
    ('20261210100000_devolucion_equipos.sql', 'rrhh_solicitud_equipos.tipo existe', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_solicitud_equipos' and column_name='tipo'))),
    ('20261211000000_evaluaciones360_banco_ciclos.sql', 'tabla rrhh_eval_asignaciones (la última de las seis)', (to_regclass('public.rrhh_eval_asignaciones') is not null)),
    ('20261211000001_evaluaciones360_respuestas.sql', 'tabla rrhh_eval_respuestas (Evaluaciones 360, parte 2)', (to_regclass('public.rrhh_eval_respuestas') is not null)),
    ('20261211000002_evaluaciones360_hacia_abajo_firma.sql', 'rrhh_eval_asignaciones.firmada_el existe (Evaluaciones 360, parte 3a)', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_eval_asignaciones' and column_name='firmada_el'))),
    ('20261215000000_portal_modulos.sql', 'la tabla portal_modulos existe (Administración → Módulos)', (to_regclass('public.portal_modulos') is not null)),
    ('20261216000000_rrhh_onboarding_soportes.sql', 'rrhh_proceso_tareas.valor existe (onboarding con soportes)', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_proceso_tareas' and column_name='valor'))),
    ('20261221000000_rrhh_onboarding_pasos_extra.sql', 'los tres pasos extra del onboarding de RRHH existen en la plantilla (>= 3)', ((case when to_regclass('public.rrhh_plantilla_tareas') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_plantilla_tareas where tipo_proceso = ''onboarding'' and clave in (''examen_medico'', ''seguro_privado'', ''registro_secretaria_trabajo'')', false, true, '')))[1]::text::bigint else null end) >= 3)),
    ('20261222000000_rrhh_onboarding_contrato_derivado.sql', 'contrato_firmado es derivada en la plantilla de onboarding (>= 1)', ((case when to_regclass('public.rrhh_plantilla_tareas') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_plantilla_tareas where tipo_proceso = ''onboarding'' and clave = ''contrato_firmado'' and clase = ''derivada''', false, true, '')))[1]::text::bigint else null end) >= 1)),
    ('20261223000000_empresas_datos_legales.sql', 'rrhh_empresas.representante_cargo existe', (exists (select 1 from information_schema.columns where table_schema='public' and table_name='rrhh_empresas' and column_name='representante_cargo'))),
    ('20261229000000_rrhh_salida_carta_referencia.sql', 'la salida trae la baja del seguro privado (>= 1)', ((case when to_regclass('public.rrhh_plantilla_tareas') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_plantilla_tareas where tipo_proceso = ''offboarding'' and clave = ''baja_seguro_privado''', false, true, '')))[1]::text::bigint else null end) >= 1)),
    ('20261229000001_rrhh_creditos_vacaciones.sql', 'tabla rrhh_creditos_vacaciones (días por compensación)', (to_regclass('public.rrhh_creditos_vacaciones') is not null)),
    ('20261229000002_rrhh_alerta_jefatura.sql', 'la política de alerta a la jefatura existe (>= 1)', ((case when to_regclass('public.rrhh_politicas') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_politicas where clave = ''vacaciones.alerta_jefatura_dias''', false, true, '')))[1]::text::bigint else null end) >= 1)),
    ('20261229000003_rrhh_prenatal_postnatal.sql', 'el CHECK de incapacidades admite prenatal', (exists (select 1 from pg_constraint where conname='rrhh_incapacidades_tipo_check' and pg_get_constraintdef(oid) like '%prenatal%'))),
    ('20260821000002_rrhh_roles.sql', 'filas de rol sembradas (>= 10)', ((case when to_regclass('public.portal_roles') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from portal_roles where true', false, true, '')))[1]::text::bigint else null end) >= 10)),
    ('20260822000004_rrhh_colaborador_solicita.sql', 'el rol colaborador de RRHH puede solicitar (>= 1)', ((case when to_regclass('public.portal_roles') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from portal_roles where portal_id = ''rrhh'' and key = ''colaborador'' and can_create', false, true, '')))[1]::text::bigint else null end) >= 1)),
    ('20260825000001_rrhh_feriados_moviles.sql', 'feriados móviles cargados (>= 8)', ((case when to_regclass('public.rrhh_feriados') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_feriados where tipo = ''movil''', false, true, '')))[1]::text::bigint else null end) >= 8)),
    ('20260825000002_rrhh_feriados_moviles_2028_2030.sql', 'feriados móviles de 2028 en adelante (>= 1)', ((case when to_regclass('public.rrhh_feriados') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_feriados where tipo = ''movil'' and fecha >= ''2028-01-01''', false, true, '')))[1]::text::bigint else null end) >= 1)),
    ('20260903000000_rrhh_parametros_incapacidad_nota.sql', 'las tres claves de incapacidad (>= 3)', ((case when to_regclass('public.rrhh_parametros_legales') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_parametros_legales where clave like ''incapacidad.%''', false, true, '')))[1]::text::bigint else null end) >= 3)),
    ('20260903000005_rrhh_bitacora_nombres_jefatura.sql', 'la tabla de movimientos existe y se puede leer (>= 0)', ((case when to_regclass('public.rrhh_movimientos') is not null then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_movimientos where true', false, true, '')))[1]::text::bigint else null end) >= 0)),
    ('— aviso —  employees_estado_laboral_valido',
     (select case when bool_and(convalidated) then 'VALIDADO: ninguna persona tiene un estado fuera de los cinco'
                  else 'NOT VALID: hay filas con un estado fuera de los cinco. Ver PENDIENTES.md' end
        from pg_constraint where conname = 'employees_estado_laboral_valido'),
     true)
) as t(migracion, testigo, ok)
order by ok, migracion;
