# Qué migraciones corrieron en la nube

**Una fila por migración. 76 filas.** Este archivo responde una sola pregunta, y es la que hoy
nadie puede contestar: *¿esta migración está aplicada en el Supabase de producción?*

## Por qué existe

Las migraciones de este repositorio se aplican **a mano**, pegándolas en el SQL Editor de Supabase.
No hay una tabla de control: el repositorio no sabe qué corrió. Al 2026-11-17, de las 25 migraciones
posteriores al 2026-09-04, **23 no tenían una sola línea escrita en ningún lado** diciendo que se
habían corrido. Y las dos plantillas de verificación de los Incrementos 1 y 2 de multiempresa están,
todavía hoy, con Fecha, Quién probó y Commit **en blanco**: el formulario existe y nadie lo llenó.

Eso no es un problema de prolijidad. Significa que cada despliegue se planifica sobre una base en
estado desconocido, y que un rollback se decide a ciegas.

## Cómo se llena

**No se llena a mano, de memoria.** Se corre el verificador y se copia lo que dice:

1. Pegar `supabase/migrations/verificar-estado-base.sql` entero en el SQL Editor de Supabase y
   correr. Es de solo lectura: no escribe nada, y se puede correr en producción a cualquier hora.
2. Devuelve `CORRIO` o `FALTA` para las 68, de una sola vez.
3. Pasar ese resultado a la columna **Estado**, y llenar el acta de cada fila que cambie.

Una corrida contesta las 68 filas. No hace falta ir migración por migración.

## La gramática

Es la de `docs/operacion/gramatica-del-acta.md`, la misma que usa el plan maestro. Los cuatro
campos del acta son obligatorios, y **«Qué se observó» no es un visto bueno**: es lo que la persona
vio, con números si los hubo.

Los tres estados posibles:

- **corrió** — el verificador dijo `CORRIO` y el acta está llena.
- **falta** — el verificador dijo `FALTA`. Hay que correrla, y eso es trabajo, no una anotación.
- **sin confirmar** — nadie corrió el verificador todavía contra esta fila. Es el estado inicial de
  todas menos dos, y **se sale de él corriendo el verificador**, no discutiéndolo.

Un estado `corrió` con campos del acta vacíos es exactamente el modo de fallo que este archivo
viene a corregir, y `lib/operacion/registro-migraciones.test.ts` lo prohíbe.

## Lo que ya se sabe

**2026-11-21. Las 62 están aplicadas.**

`verificar-estado-base.sql` corrió entero en el SQL Editor y contestó las 62 de una vez: **61
CORRIO y 1 FALTA**. La única que faltaba —`20260903000001_portal_users_correo_normalizado.sql`— se
corrió ese mismo día y quedó cerrada.

No era cosmética, y el momento era exactamente el que su propia cabecera anticipaba: sin el índice,
`portal_users.email` es `UNIQUE` pero distingue mayúsculas, mientras `getPortalUserByEmail` busca
siempre en minúsculas. Una fila creada a mano en el SQL Editor con una sola mayúscula —que es el
procedimiento documentado para dar acceso a alguien de otro dominio, el escenario multiempresa que
está vivo— quedaba **invisible para el portal**. El síntoma: «le creé el usuario y no puede entrar»,
con la fila a la vista en la tabla.

### La corrida anterior, y por qué devolvió una línea

La primera corrida devolvió **una sola línea** en vez de las 62:
el archivo tenía tres partes y el editor de Supabase muestra el resultado del último `select` y no
muestra los `NOTICE`. Ya está corregido —ahora es una sola consulta que devuelve 63 filas— pero de
esa corrida quedó un dato firme, que era justamente el que `PENDIENTES.md` advertía:

> `employees_estado_laboral_valido` → **VALIDADO**

O sea que el `CHECK` de los cinco estados laborales **no quedó `NOT VALID`**: no hay ninguna persona
con un estado fuera de los cinco, y no hay lista que llevarle a RRHH. La migración
`20260910000000_employees_estado_laboral.sql` corrió y corrió entera.

## El registro

| Migración | Estado | Fecha | Quién | Commit | Qué se observó |
|---|---|---|---|---|---|
| `20240101000000_init.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20240102000000_grants.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20240103000000_activity_entity_ids.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20240105000000_tickets.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20240110000000_portal_users.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20240115000000_portal_roles.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260707_fase0_reclamos_polizas_ot_portal_cliente.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260720000000_reclamos_incremento1.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260729000000_reclamos_incremento2.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260820000000_seguridad_revocar_anon.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260821000000_reclamos_sf_case_id.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260821000000_rrhh_permisos.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260821000000_super_admin_guardrail.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260821000001_rrhh_catalogos.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260821000002_rrhh_roles.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260821000003_rrhh_sync_dept.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260821010000_it_manager_nucleo.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260822000000_correo_bienvenida.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260822000000_rrhh_expediente.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260822000001_rrhh_documentos.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260822000002_rrhh_expediente_detalle.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260822000003_rrhh_vacaciones.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260822000004_rrhh_colaborador_solicita.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260823000000_assets_vinculados.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260823000000_rrhh_procesos.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260824000000_rrhh_incapacidades.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260824000001_rrhh_desempeno.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260825000000_rrhh_centros_costo.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260825000001_rrhh_feriados_moviles.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260825000002_rrhh_feriados_moviles_2028_2030.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260903000000_rrhh_parametros_incapacidad_nota.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260903000001_portal_users_correo_normalizado.sql` | corrió | 2026-11-21 | Jeffrey | `6f0e12f` | Era la única FALTA de las 62. Se corrió el mismo día: la consulta de duplicados previa no devolvió ninguno, el `update` normalizó, y `select indexname from pg_indexes` devuelve `portal_users_email_lower_unico`. |
| `20260903000002_rrhh_incapacidades_reportadas.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260903000003_rrhh_comentarios.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260903000004_rrhh_movimiento_cambio_puesto.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260903000005_rrhh_bitacora_nombres_jefatura.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260904000000_rrhh_avisos_enviados.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260905000000_rrhh_archivos_empresa.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260905000001_employees_contacto_laboral.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260906000000_rrhh_expediente_autoservicio.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260907000000_rrhh_politicas.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260908000000_rrhh_contratos_documento.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260909000000_rrhh_autoevaluacion.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260910000000_employees_estado_laboral.sql` | corrió | 2026-11-21 | Jeffrey | `1cba30f` | El CHECK `employees_estado_laboral_valido` existe y está **VALIDADO**: ninguna persona tiene un estado fuera de los cinco, así que no quedó `NOT VALID` y no hay lista que resolver a mano. |
| `20260910000000_multiempresa_cimientos.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260911000000_multiempresa_it_manager.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260911000001_multiempresa_drop_licenses_company.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260911000002_multiempresa_fix_rpc_onboarding_empresa.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260918000000_nomina_catalogo_conceptos.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20260927000000_google_workspace.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261002000000_licencias_google_sku.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261011000000_fechas_en_honduras.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261012000000_rrhh_pulse.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261015000000_rrhh_tramites.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261016000000_rrhh_tramites_documento_huerfano.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261017000000_rrhh_tramites_ausencia_huerfana.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261018000000_rrhh_notificaciones.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261022000000_rrhh_casos.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261023000000_rrhh_permisos_guiado.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261023000001_rrhh_ausencias_quita_unique3.sql` | corrió | 2026-11-21 | Jeffrey | `bfac09c` | Corrida completa de `verificar-estado-base.sql` en el SQL Editor: 61 de 62 en CORRIO. |
| `20261101000000_rrhh_ausencias_empresa.sql` | corrió | 2026-11-02 | Jeffrey | `d221c7d` | Los cinco pasos del orden de despliegue, con el verificador en 9 OK dos veces y conteos idénticos. Ver PENDIENTES.md. |
| `20261101000001_rrhh_ausencias_empresa_quitar_default.sql` | corrió | 2026-11-02 | Jeffrey | `d221c7d` | Los cinco pasos del orden de despliegue, con el verificador en 9 OK dos veces y conteos idénticos. Ver PENDIENTES.md. |
| `20261121000000_nomina_catalogo_rls.sql` | corrió | 2026-11-30 | Jeffrey | `31cc8fc` | Migración correctiva de H8: RLS, `revoke` y `grant` para las cuatro tablas del catálogo de nómina, que `20260918000000` creó sin ellas. Corrida en el SQL Editor antes del merge. El verificador propio (`verificar-20261121-nomina-catalogo.sql`) dio **7 OK de 7** más el informativo: RLS encendida en las cuatro (chequeo 1 = 4), `service_role` con los cuatro verbos (chequeo 4 = 16), `anon` y `authenticated` en cero, sin TRUNCATE/TRIGGER/REFERENCES, cero políticas y 0 filas cargadas. **Hizo falta correrla DOS veces**: la primera corrida no tomó —el verificador dio los chequeos 1 y 4 en FALLA con obtenido 0, o sea RLS apagada y `service_role` sin un solo privilegio, que es el estado de antes— y la segunda quedó. Vale como aviso para las que siguen: un «Success» del editor no prueba que el archivo se haya corrido entero, y el chequeo 1 es fiable porque lee `pg_class.relrowsecurity`, una columna del catálogo que ningún permiso filtra. |
| `20261121000001_rrhh_expediente_empresa.sql` | corrió | 2026-11-21 | Jeffrey | `f43d666` | Corrida en el SQL Editor. El verificador dio **9 OK de 9**. Informativos: 0 contratos, 1 documento del expediente, 6 movimientos, 0 documentos de contrato, 1 plantilla, 1 empresa distinta. **Hubo que correrla DOS veces**: la primera vez se corrió también `20261121000002` por error, lo que dejó las cinco columnas sin default y, con el código viejo todavía sirviendo, las altas del expediente rotas. Lo detectó el chequeo 8 (FALLA, obtenido 0). Se reparó volviendo a correr este mismo archivo, cuyo paso 7 reinstala el default; `pg_attrdef` confirmó las cinco con su default puesto. OJO al leer: los chequeos 4 y 5 pasaron EN VACÍO (0 contratos y 0 documentos de contrato en producción), así que el backfill que de verdad se ejercitó fue el de 1 documento, 6 movimientos y 1 plantilla. Y el verificador tenía NUEVE chequeos ese día: C-A6 le agregó después el **10** (que los tres triggers de `updated_at` hayan quedado habilitados), así que «9 OK de 9» no es un chequeo omitido sino uno que todavía no existía. Se lee en la corrida 2, y si dijera FALLA habría que habilitar el trigger a mano. **Contestado el 2026-11-30:** el verificador se repitió entero ya con el chequeo 10 y dio **10 OK de 10**, con los tres triggers habilitados (obtenido 3). La corrida doble del 21 no dejó ninguno apagado. Los seis informativos dieron los mismos números que el 21, así que en esos nueve días no nació ni una fila en las cinco tablas. |
| `20261121000002_rrhh_expediente_empresa_quitar_default.sql` | falta | ___ | ___ | ___ | **Se corrió por error el 2026-11-21 y se deshizo el mismo día**, así que su efecto NO está aplicado y el estado correcto es «falta». Va después del deploy del PR 2A, que todavía no existe. Desde entonces el archivo tiene un freno: no corre si no se descomenta `set local app.pr2a_desplegado = 'si'` dentro de su transacción. Antes de correrla de verdad: correr el verificador por segunda vez y mirar sus chequeos 4 y 5. |
| `20261130000000_rrhh_desempeno_procesos_empresa.sql` | corrió | 2026-11-30 | Jeffrey | `b1ca599` | PR 2B: `empresa_id` NOT NULL en las cinco tablas de desempeño y procesos, con backfill, preflight, default temporal e índices. Corrida en el SQL Editor ANTES del merge, y entera a la primera. El verificador propio dio **11 OK de 11** más 7 informativos. Informativos: 2 evaluaciones, 7 respuestas de evaluación, 0 amonestaciones, 4 procesos, 40 tareas de proceso, **1 empresa distinta** y 7 competencias generales. **OJO al leer:** el backfill que de verdad se ejercitó fue el de 2 + 7 + 4 + 40 = **53 filas**; la parte de `rrhh_amonestaciones` del chequeo 4 pasó EN VACÍO (0 filas en producción), igual que les pasó a los chequeos 4 y 5 del PR 2A. El chequeo 11 (filas colgadas de un documento del PR 2A o de un ticket del Incremento 2) también puede haber pasado en vacío: depende de cuántas de esas 2 evaluaciones tengan `documento_id` y cuántas de esas 40 tareas tengan `ticket_id`, y **la salida de ese día no permitía contestarlo**. Por eso el verificador lleva desde el 2026-11-30 un **informativo 19** que cuenta exactamente las filas que entran a esos tres JOIN —su denominador—, medido en los dos sentidos contra el Postgres local: 0 cuando ninguna fila tiene el vínculo (el chequeo 11 pasa sin mirar nada) y 1 en cuanto existe una, con el 11 en 0 si está sana y en 1 si se le cambia la empresa al documento. En la corrida 2 se anotan juntos. **Y el 1 del informativo 17 NO dice lo que parece:** cuenta empresas entre las filas que YA existen en las cinco tablas, así que una empresa cuyos empleados todavía no tienen ninguna fila ahí es invisible para ese número, y es justamente la empresa cuya primera alta se atribuiría mal mientras el default esté puesto. El chequeo 4 tiene el mismo punto ciego. Lo que sí cerraría el riesgo es `select count(distinct empresa_id) from employees`, que todavía no se corrió: si da 1, la ventana es inocua; si da más de 1, ver PENDIENTES.md («Lo que ese 1 dice, y lo que NO dice»). Probada antes contra un Postgres 16 local con las 65 migraciones anteriores corridas desde cero (64 aplican y la del quitar-default del PR 2A aborta por su freno) y datos en DOS empresas: los cinco escenarios del molde más cinco propios. |
| `20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql` | falta | ___ | ___ | ___ | PR 2B: quita el default temporal de las cinco. **El estado es «falta» y no «sin confirmar» porque está medido:** el chequeo 8 de su propio verificador dio OK el 2026-11-30, y ese OK es la prueba de que el default sigue puesto, o sea que este archivo no está aplicado. Su precondición NO es el merge de C-B1: es que **C-B2 y C-B3 estén desplegadas**, que son las que ponen `empresa_id` en las 33 consultas. Correrla antes deja al grupo entero sin poder crear evaluaciones, respuestas de autoevaluación, amonestaciones, procesos ni tareas, porque los seis sitios de escritura siguen sin mandar la columna. **Trae el freno de fábrica**, que es la lección del 2026-11-21: no corre si no se descomenta `set local app.pr2b_desplegado = 'si'` dentro de su transacción. Comprobado contra el Postgres local: sin descomentar aborta y deja los cinco defaults puestos; con la línea, corre, el insert sin `empresa_id` vuelve a fallar y correrla dos veces seguidas es seguro. Antes de correrla de verdad: correr el verificador por segunda vez y mirar sus chequeos 4, 5, 6 y 11. |
| `20261204000000_rrhh_tareas_documento.sql` | corrió | 2026-12-04 | Jeffrey | `a8a371f` | Tareas de proceso que piden un documento: `clase` admite `subida` y `firma` en las dos tablas, `tipo_documento` en plantilla y tarea, `employees.correo_personal`, `rrhh_documentos.proceso_tarea_id` e índice. **Corrida en producción el 2026-12-04, después del merge de los PR 126–129.** Verificador `verificar-20261204-rrhh-tareas-documento.sql` en OK. |
| `20261204000001_rrhh_firma.sql` | corrió | 2026-12-04 | Jeffrey | `a8a371f` | Módulo de firma de documentos: `rrhh_plantillas_firma`, `rrhh_solicitudes_firma`, `rrhh_firmas` (inmutable: triggers contra UPDATE, DELETE y TRUNCATE), `rrhh_firma_intentos`, `plantilla_firma_id` en las dos tablas de tareas y bucket privado `rrhh-firmas`. **Corrida en producción el 2026-12-04, después del merge de los PR 126–129.** Verificador `verificar-20261204-rrhh-firma.sql` en OK. |
| `20261204000002_rrhh_firma_intentos_fn.sql` | corrió | 2026-12-04 | Jeffrey | `a8a371f` | Función `rrhh_firma_registrar_intento(ip, ventana)`: incrementa atómicamente el contador de intentos del enlace público de firma (`insert ... on conflict do update ... returning`). **Corrida en producción el 2026-12-04, después del merge de los PR 126–129.** Probada en producción: el límite por IP cortó los intentos al llegar al tope. |
| `20261204000003_rrhh_documentos_descargo_firmado.sql` | corrió | 2026-12-04 | Jeffrey | `a8a371f` | El CHECK `rrhh_documentos_tipo_check` admite `descargo_firmado` (el PDF firmado que se registra en el expediente). **Corrida en producción el 2026-12-04, después del merge de los PR 126–129.** Probada en producción: la firma registra `descargo_firmado` en el expediente. |
| `20261205000000_hoja_equipos.sql` | corrió | 2026-12-04 | Jeffrey | `3dbfacd` | Hoja de responsabilidad de equipos: `assets.condicion` (CHECK nueva/buena/usada/reacondicionada, nullable), `rrhh_plantillas_documento` (texto versionado y global, con la v1 de `hoja_responsabilidad_equipos` sembrada) y `rrhh_solicitud_equipos` (vínculo solicitud↔equipos con los datos congelados). **Se corre ANTES del deploy del código que lee `condicion`** (si el código sale primero, las consultas de equipos fallan por columna inexistente). Verificador `verificar-20261205-hoja-equipos.sql`: debe dar 16 OK. |
| `20261209000000_plantillas_modulo.sql` | corrió | ___ | ___ | ___ | **El testigo (rrhh_plantillas_gestores) está en producción** según verificar-estado-base.sql del 2026-12-12; la fecha de la corrida no quedó anotada. Módulo de plantillas, PR 1: `rrhh_plantillas_documento` deja de ser global (`empresa_id` NOT NULL; cada versión se copia a cada empresa de `rrhh_empresas` y se borran las globales), `rrhh_plantillas_gestores`, la función `rrhh_plantilla_nueva_version` y los triggers de inmutabilidad y anti-TRUNCATE. **Cómo correrla:** (1) pegar la migración entera en el SQL Editor; se detiene sola, sin cambios, si hay textos globales y `rrhh_empresas` está vacía. (2) Pegar `verificar-20261209-plantillas.sql`: todas las filas tienen que decir OK (22 de 22). En el verificador viejo `verificar-20261205-hoja-equipos.sql` los chequeos 11 a 15 pueden decir FALLA y es lo esperado: esta migración los reemplaza (ya no hay único global ni texto global). (3) **Desplegar enseguida.** **Ventana entre la migración y el deploy:** con 1 sola empresa el código viejo sigue funcionando; con N>1 empresas su lectura de una sola fila falla, así que no se genera ninguna hoja hasta el deploy. La asignación de equipos NO se bloquea; las hojas de esa ventana se reenvían desde IT Manager. **Empresas nuevas:** una empresa creada después de la migración no tiene texto de la hoja hasta que un admin o gestor lo cargue en RRHH → Plantillas; el chequeo 9 del verificador («cada empresa tiene la hoja») dirá FALLA para ella y es lo esperado. |
| `20261211000000_evaluaciones360_banco_ciclos.sql` | corrió | 2026-12-12 | Jeffrey | `6c9ae23` | **Corrida en producción el 2026-12-12, antes del deploy**, con su verificador en OK (19 de 19). Primera vez contra un Postgres real: los chequeos que comparan el texto de los CHECK coincidieron. Evaluaciones 360, parte 1: las seis tablas del banco de preguntas, ciclos y asignaciones, con RLS, `revoke` y `grant`. Se corre a mano en el SQL Editor; su verificador propio es `verificar-20261211-evaluaciones360-banco-ciclos.sql` (19 chequeos más 2 informativos). Aún no se corrió. **Orden de despliegue:** correr la migración y su verificador (esperado: 19 OK) ANTES de desplegar el código; después, prueba de humo (crear una sección y una pregunta, crear y abrir un ciclo de prueba, y cerrarlo). Es independiente de las demás pendientes: depende solo de `rrhh_empresas`, `employees` y `rrhh_normalizar_nombre`, que ya existen en `main`. Nunca se corrió contra un Postgres real; los chequeos 8 y 13 del verificador comparan nombres, no definiciones. Ver `docs/operacion/evaluaciones-360-parte1.md`. |
| `20261211000001_evaluaciones360_respuestas.sql` | corrió | 2026-12-12 | Jeffrey | `6c9ae23` | **Corrida en producción el 2026-12-12, antes del deploy**, con su verificador en OK (15 de 15). Primera vez contra un Postgres real: los chequeos que comparan el texto de los CHECK coincidieron. Evaluaciones 360, parte 2: tabla `rrhh_eval_respuestas` (lo que cada persona responde en su asignación), con RLS, `revoke` y `grant`; la llave a la asignación es COMPUESTA (`asignacion_id, empresa_id` hacia el único `(id, empresa_id)` que la migración añade a `rrhh_eval_asignaciones`: respaldo en la base del upsert por derivación) y todas son `restrict` a propósito. Se corre a mano en el SQL Editor; su verificador propio es `verificar-20261211b-evaluaciones360-respuestas.sql` (15 chequeos más 1 informativo; compara las definiciones reales). Aún no se corrió. **Orden de despliegue:** corre DESPUÉS de `20261211000000_evaluaciones360_banco_ciclos.sql` (necesita `rrhh_eval_asignaciones` y `rrhh_eval_ciclo_preguntas`); migración y verificador (esperado: 15 OK) ANTES de desplegar el código de la parte 2. Nunca se corrió contra un Postgres real; los chequeos 11, 12 y 13 del verificador comparan el texto exacto de cada `check` tal como se espera que lo devuelva Postgres: ante una FALLA ahí, comparar con la definición real antes de culpar a la migración. Prueba de humo y cómo quitar el ciclo de prueba (borrar primero las respuestas): `docs/operacion/evaluaciones-360-parte2.md`. |
| `20261211000002_evaluaciones360_hacia_abajo_firma.sql` | corrió | 2026-12-12 | Jeffrey | `6c9ae23` | **Corrida en producción el 2026-12-12, antes del deploy**, con su verificador en OK (11 de 11). Primera vez contra un Postgres real: los chequeos que comparan el texto de los CHECK coincidieron. Evaluaciones 360, parte 3a: cinco columnas nuevas en `rrhh_eval_asignaciones` (`comentario_jefatura`, `plan_accion`, `firmada_el`, `firmada_por_email`, `comentario_colaborador`) y dos CHECK (`rrhh_eval_asignaciones_notas_largo`: los tres textos de hasta 2000 caracteres; `rrhh_eval_asignaciones_firma_valida`: `firmada_el` solo con tipo `equipo` y estado `enviada`). La firma es `firmada_el`: no hay tabla nueva ni se toca el CHECK de `estado`. **Además** crea la función y el trigger `rrhh_eval_respuestas_fijas_al_firmar` (BEFORE INSERT OR UPDATE OR DELETE sobre `rrhh_eval_respuestas`, SECURITY INVOKER): rechaza escribir o borrar respuestas de una asignación firmada, o de la autoevaluación de quien ya firmó su evaluación hacia abajo del ciclo; es el respaldo en la base que cierra la carrera entre un guardado y la firma. Idempotente. Se corre a mano en el SQL Editor; su verificador propio es `verificar-20261211c-evaluaciones360-hacia-abajo-firma.sql` (11 chequeos más 1 informativo; compara las definiciones reales, que el CHECK de `estado` no cambió y la forma de la función y del trigger). Aún no se corrió. **Orden de despliegue:** corre DESPUÉS de `20261211000001_evaluaciones360_respuestas.sql` (el trigger va sobre `rrhh_eval_respuestas`); migración y verificador (esperado: 11 OK) ANTES de desplegar el código de la parte 3a. Por el trigger, quitar un ciclo de prueba con firmas exige quitar antes las firmas: ver `docs/operacion/evaluaciones-360-parte3a.md`. Nunca se corrió contra un Postgres real; los chequeos 6, 7 y 8 comparan el texto exacto de cada `check` tal como se espera que lo devuelva Postgres: ante una FALLA ahí, comparar con la definición real antes de culpar a la migración. |
