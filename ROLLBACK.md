# Volver atrás un deploy

**Está en la raíz a propósito.** Antes este procedimiento vivía en la línea 1710 de `PENDIENTES.md`,
que tiene 1835 líneas. A las once de la noche, con el portal caído, nadie lo encuentra ahí.

---

## Lo primero, en una línea

> **Revertir el deploy de Vercel NO alcanza, y además rompe cosas.** Hay cuatro migraciones que
> quitaron un default que el código viejo necesitaba. Si volvés atrás más allá de ciertos commits,
> tenés que pegar también el reverso correspondiente, o el módulo queda caído en silencio.

---

## Las cuatro trampas

| Trampa | Desde | Qué rompe si volvés atrás sin el reverso |
|---|---|---|
| **Ausencias de RRHH** | 2026-11-02 (`f054108`) | Toda alta de vacaciones, ausencia, incapacidad, período, comentario y aviso |
| **IT Manager** | 2026-09-11 (`b2690d7`) | Toda alta de equipo, licencia, asignación, ticket y comentario, más cada renglón de bitácora |
| **Expediente** | PR 2A (`ca31a54`) | Toda alta de contrato, documento del expediente, movimiento, documento de contrato y plantilla |
| **Desempeño y procesos** | PR 2B, 2026-12-03 (`aabf0f4`) | Toda evaluación, respuesta (del evaluador y de la autoevaluación), amonestación, proceso de alta o baja y tarea de checklist |

Las cuatro fallan igual, con el mismo mensaje:

```
null value in column "empresa_id" violates not-null constraint
```

La de IT Manager tiene **un segundo filo**: además borró la columna `licenses.company`, que el
código anterior a ese deploy escribe. Ahí el error es otro y aparece aunque repongas los defaults:

```
column "company" of relation "licenses" does not exist
```

Un reverso que solo repusiera defaults no arregla eso. Por eso el reverso de IT Manager repone
también la columna.

---

## Qué hacer, según hasta dónde volvés

Los reversos se **acumulan**: cuanto más atrás volvés, más hay que pegar.

### 1. A `cf7eab0` o `aabf0f4` (los dos deployments con el código del PR 2B)

**No hay que hacer nada.** Los dos llevan el código nuevo en las cuatro áreas.

### 2. A `ca31a54` (PR #119, el PR 2A), o a un commit posterior a él y anterior a `aabf0f4`

El código no escribe `empresa_id` en las cinco tablas de desempeño y procesos. Pegá en el SQL Editor:

```
supabase/migrations/reverso-20261130000001_reponer_default_empresa.sql
```

### 3. A un commit anterior a `ca31a54`, pero posterior al 2026-11-02 (`f054108`)

A lo anterior se suma el expediente: el código tampoco escribe `empresa_id` en contratos, documentos,
movimientos, documentos de contrato ni plantillas. Pegá el reverso de desempeño y **volvé a correr**
`20261121000001_rrhh_expediente_empresa.sql`, cuyo paso 7 reinstala el default (ver «La tercera
trampa» más abajo, que incluye su segundo filo):

```
supabase/migrations/reverso-20261130000001_reponer_default_empresa.sql
supabase/migrations/20261121000001_rrhh_expediente_empresa.sql
```

### 4. A `d35ad7d` (PR #115, 2026-11-01) o anterior, pero posterior al 2026-09-11

Además de lo del punto 3, el código no escribe `empresa_id` en las seis tablas de ausencias:

```
supabase/migrations/reverso-20261130000001_reponer_default_empresa.sql
supabase/migrations/20261121000001_rrhh_expediente_empresa.sql
supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql
```

### 5. A un commit anterior al 2026-09-11

Las cuatro trampas a la vez. Pegá **los tres reversos** y volvé a correr la migración del expediente:

```
supabase/migrations/reverso-20261130000001_reponer_default_empresa.sql
supabase/migrations/20261121000001_rrhh_expediente_empresa.sql
supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql
supabase/migrations/reverso-20260911000001_reponer_empresa_it_manager.sql
```

---

## Al volver adelante

1. Desplegá el código nuevo.
2. Pegá otra vez las migraciones originales, para quitar los defaults (las dos de RRHH y la de
   desempeño llevan un freno que hay que levantar a propósito: leé su cabecera):
   - `20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql` (si habías usado su reverso)
   - `20261121000002_rrhh_expediente_empresa_quitar_default.sql` (si habías vuelto a correr la del expediente)
   - `20261101000001_rrhh_ausencias_empresa_quitar_default.sql`
   - `20260911000001_multiempresa_drop_licenses_company.sql` (si habías usado ese reverso)
3. **Revisá lo que se creó durante la ventana.** Mientras el default estuvo puesto, toda fila nueva
   quedó atribuida a la **empresa principal**, aunque la persona fuera de otra. Eso es justo la
   puerta que el `NOT NULL` vino a cerrar:

```sql
select a.id, a.employee_id, a.empresa_id, e.empresa_id as empresa_de_la_persona
  from rrhh_ausencias a join employees e on e.id = a.employee_id
 where a.empresa_id is distinct from e.empresa_id;
```

(y lo mismo para `rrhh_solicitudes`, `rrhh_incapacidades`, `rrhh_periodos_vacaciones`,
`rrhh_comentarios` y `rrhh_avisos_enviados`). Para las cinco tablas de desempeño y procesos, la
consulta de revisión viene al final del propio `reverso-20261130000001_reponer_default_empresa.sql`.

4. Corré `supabase/migrations/verificar-estado-base.sql` y anotá el resultado en
   `docs/operacion/migraciones-corridas.md`.

---

## La tercera trampa: el expediente (ya aplicada)

`20261121000002_rrhh_expediente_empresa_quitar_default.sql` quita el default temporal de
`empresa_id` en las cinco tablas del expediente. **Está aplicada**: el 2026-12-01 se comprobó en la
base que `rrhh_contratos`, `rrhh_documentos`, `rrhh_movimientos`, `rrhh_contratos_documento` y
`rrhh_plantillas_contrato` no tienen default.

Volver a un commit anterior al deploy del PR 2A (`ca31a54`) deja al código viejo sin poder dar de
alta un contrato, un documento del expediente, un movimiento, un documento de contrato ni una
plantilla, con el mismo mensaje:

```
null value in column "empresa_id" violates not-null constraint
```

El reverso es volver a correr `20261121000001_rrhh_expediente_empresa.sql`, cuyo paso 7 reinstala
el default. No hay un `reverso-*.sql` aparte por eso: el archivo de ida ya es el de vuelta, y su
cabecera lo dice.

### El segundo filo de esta trampa: las plantillas de contrato

Reponer el default **no alcanza**, igual que no alcanzaba en IT Manager. La migración hace además
otra cosa que ningún reverso deshace: `20261121000001` borra el índice único GLOBAL de plantillas
(`rrhh_plantillas_contrato_nombre_uq`) y crea uno por empresa. Volver a correr el archivo de ida no
lo recrea —el `drop … if exists` es un no-op y el `create … if not exists` es el del índice nuevo—.

Eso por sí solo no rompe nada. Lo que sí importa es lo que el código VIEJO hace con esa tabla:
`getPlantillaActiva` era un `.eq('activo', true).order('updated_at desc').limit(1)` sobre TODA la
tabla, sin filtro de empresa. O sea que, con el código viejo sirviendo, **un contrato de MPL puede
imprimirse con la plantilla de AISA** —su membrete, su razón social, su RTN— si esa fue la última
que se editó. Es el mismo fallo que C-A3 vino a cerrar.

Mientras estés vuelto atrás, el control es de datos y se hace en un minuto:

```sql
select p.id, p.nombre, p.activo, p.updated_at, e.nombre as empresa
  from rrhh_plantillas_contrato p left join rrhh_empresas e on e.id = p.empresa_id
 where p.activo order by p.updated_at desc;
```

Si aparece más de una empresa, dejá activa SOLO la de la empresa principal hasta volver adelante.

**Esto no es teórico: pasó el 2026-11-21.** Ese archivo se corrió por error junto con la migración,
con el código viejo sirviendo tráfico, y las altas del expediente quedaron rotas hasta que se
repuso el default. Se detectó por el chequeo 8 del verificador. Desde entonces el archivo lleva un
freno que lo obliga a declarar explícitamente que el PR 2A está desplegado.

---

## La cuarta trampa: desempeño y procesos (ya aplicada)

`20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql` hace con las cinco tablas de
desempeño y procesos —`rrhh_evaluaciones`, `rrhh_evaluacion_respuestas`, `rrhh_amonestaciones`,
`rrhh_procesos` y `rrhh_proceso_tareas`— exactamente lo que la tercera hace con el expediente.
**Está aplicada desde el 2026-12-03**, con el código del PR 2B (C-B2 y C-B3, PR #120, `aabf0f4`) ya
desplegado.

Se aplicó con el verificador previo en OK y después de probar, en producción, con una persona de AISA
(fila nueva en cada una de las cinco tablas, todas con la empresa correcta; los chequeos 4, 5 y 6 del
verificador dieron 0 filas con empresa distinta). Desde entonces el chequeo 8 del verificador dice
FALLA, y es lo correcto: es la prueba de que el archivo se corrió.

Volver a un commit anterior a `aabf0f4` deja al código viejo sin poder crear evaluaciones, respuestas
de autoevaluación, amonestaciones, procesos ni tareas, con el mismo mensaje:

```
null value in column "empresa_id" violates not-null constraint
```

El reverso es este parche, para pegar en el SQL Editor:

```
supabase/migrations/reverso-20261130000001_reponer_default_empresa.sql
```

Repone el default (la empresa principal) en las cinco tablas, es idempotente, y trae al final dos
consultas de solo lectura: la comprobación de que el default quedó puesto y la revisión de las filas
que se escribieron en la ventana con una empresa distinta a la de su persona (las respuestas y las
tareas se miran contra la persona de su evaluación o su proceso, no solo contra su padre: con el
default puesto, padre e hija caen juntos en la principal y parecerían coincidir). Esa revisión se
corre al volver adelante, **antes** de volver a quitar el default; al corregir un padre hay que
corregir también sus hijas.

Volver a correr `20261130000000_rrhh_desempeno_procesos_empresa.sql`, cuyo paso 7 también reinstala
el default, sigue siendo una alternativa, pero rehace el backfill y los índices. Comprobado contra un
Postgres 16 local, con esa alternativa: tras quitar el default, el insert sin `empresa_id` falla; tras
volver a correr la de ida, el mismo insert pasa y cae en la empresa principal. **El parche nuevo
todavía no se ha corrido**: de él se validaron solo sus consultas de lectura contra la base real.

El archivo de quitar el default **trae el freno de fábrica**: no corre si no se descomenta
`set local app.pr2b_desplegado = 'si'` dentro de su transacción. Eso es herencia directa del
2026-11-21 y no de un susto propio.

---

## La migración que NO tiene reverso, y no es un olvido

`20261121000000_nomina_catalogo_rls.sql` enciende RLS y acota los permisos de las cuatro tablas
del catálogo de nómina. **No tiene reverso, a propósito**, por dos razones:

1. **Deshacerla reabre el agujero.** Es una migración correctiva de seguridad (H8): volverla atrás
   deja las cuatro tablas sin RLS y con los permisos por defecto, que es el estado que vino a
   cerrar. No hay escenario de rollback en el que eso sea lo que querés.
2. **No rompe nada hacia atrás.** No agrega ni quita columnas, ni defaults, ni constraints. El
   código anterior a este deploy no consulta esas cuatro tablas —están vacías y ningún módulo las
   usa todavía— así que volver a un commit previo funciona con la migración puesta.

Si algún día hubiera que deshacerla de verdad, son cuatro `alter table … disable row level
security` y un `grant all … to service_role`. No se deja escrito como reverso porque un archivo
`reverso-*.sql` en esta carpeta se lee como «esto hay que pegarlo al volver atrás», y acá no.

**Módulo de plantillas (`20261209000000_plantillas_modulo.sql`):** el rollback es solo de código; los datos van hacia adelante y el código viejo nunca escribió esa tabla. Con más de una empresa, revertir el deploy deja la hoja en el estado de la ventana (el código viejo no puede leer el texto por empresa y no se genera ninguna hoja).

---

## Lo que el reverso de IT Manager NO recupera

Los valores que `licenses.company` tenía antes del drop. Esa columna se borró y sus datos se fueron
con ella: al reponerla, las filas existentes toman el default `'MPL Asesores'`, que es lo que tenía
desde `20240101000000_init.sql`. Para un rollback de emergencia alcanza —el código viejo vuelve a
poder escribir— pero si alguna licencia tenía otra razón social, se perdió.

---

## Módulos del portal (`portal_modulos`)

La migración `20261215000000_portal_modulos.sql` crea una tabla nueva y no toca ninguna existente. El
código anterior no la conoce, así que dejarla no estorba. Antes de borrarla hay que reponer cualquier
módulo que se haya dejado deshabilitado, porque el código nuevo lee esta tabla. Es este reverso:

```
supabase/migrations/reverso-20261215000000_portal_modulos.sql
```

## Onboarding con soportes (`rrhh_plantilla_tareas` y `rrhh_proceso_tareas`)

La migración `20261216000000_rrhh_onboarding_soportes.sql` agrega `dato_requerido` (plantilla y tarea) y
`valor` (tarea), suelta las dos restricciones «una derivada es del carril IT» y resiembra cuatro pasos
de RRHH del onboarding (se corre ANTES de desplegar el código de la reforma, PR 182 en adelante: el código nuevo lee estas columnas). El reverso las restaura tal cual estaban y devuelve esos pasos a `declarativa`.
Ojo: borra la columna `valor`, donde IT anota cuentas de correo y accesos; el propio archivo trae el
`select` para respaldarla antes.

```
supabase/migrations/reverso-20261216-rrhh-onboarding-soportes.sql
```

## Onboarding: pasos extra de RRHH (`rrhh_plantilla_tareas`)

La migración `20261221000000_rrhh_onboarding_pasos_extra.sql` solo agrega tres filas a la plantilla del
onboarding (`examen_medico`, `seguro_privado` y `registro_secretaria_trabajo`, casillas de RRHH). No
cambia columnas ni restricciones y el código no depende de ella, así que dejarla no estorba. El reverso
borra esas tres filas de la plantilla; no toca las tareas de procesos ya creados:

```
supabase/migrations/reverso-20261221-rrhh-onboarding-pasos-extra.sql
```

## Onboarding: «Contrato firmado» derivado (`rrhh_plantilla_tareas`)

La migración `20261222000000_rrhh_onboarding_contrato_derivado.sql` cambia una sola fila de la plantilla: el paso
`contrato_firmado` del onboarding pasa a `derivada` (sin tipo de documento ni plantilla de firma). Se corre DESPUÉS de
desplegar el código que la lee, y no se debe volver a correr `20261216000000` después de ella. No cambia columnas ni
restricciones. El reverso devuelve el paso a `declarativa`; no toca las tareas de procesos ya creados:

```
supabase/migrations/reverso-20261222-rrhh-onboarding-contrato-derivado.sql
```

## Observaciones de RRHH de diciembre (salida, compensación, alerta, prenatal y postnatal)

Son cuatro migraciones, `20261229000000` a `20261229000003`. Los reversos se corren DESPUÉS de volver al código
anterior y en este orden (la alerta antes que la compensación: las dos recrean el CHECK de avisos):

- **Compensación**: BORRA los días por compensación registrados. Exportar `rrhh_creditos_vacaciones` antes.
- **Prenatal y postnatal**: falla a propósito si ya hay casos con esos tipos. Hay que reclasificarlos primero.

```
supabase/migrations/reverso-20261229-rrhh-prenatal-postnatal.sql
supabase/migrations/reverso-20261229-rrhh-alerta-jefatura.sql
supabase/migrations/reverso-20261229-rrhh-creditos-vacaciones.sql
supabase/migrations/reverso-20261229-rrhh-salida-carta-referencia.sql
```

---

## Cómo sé que esto funciona

No está escrito de memoria. El 2026-11-21 se levantó un Postgres 16 limpio, se le aplicaron las 62
migraciones, y se corrió el viaje completo:

1. Las 62 aplicadas → el verificador da **62 CORRIO, 0 FALTA**.
2. Se pegan los dos reversos → el verificador da **FALTA en exactamente esas dos migraciones**, y
   en ninguna otra.
3. Se vuelven a pegar las dos originales → **62 CORRIO, 0 FALTA** otra vez.
4. Los dos reversos corridos dos veces seguidas: sin error. Son idempotentes.

---

## Lo que falta, y no depende del código

- **Borrar de Vercel los deployments anteriores a `aabf0f4`** (el del PR 2B), que es la única forma de
  que nadie pueda revertir a uno peligroso por accidente: desde que las cuatro trampas están armadas,
  cualquiera anterior a ese commit lo es. Necesita acceso al tablero de Vercel; desde una
  sesión de agente da 403. Es la tarea `E5` del plan maestro.
- **Un respaldo de la base.** Hoy no hay ninguno: ni `pg_dump` programado, ni PITR documentado.
  Todo esto permite volver atrás un *esquema*; nada permite recuperar *datos* borrados por error.
  Es la tarea `E6`, y necesita una decisión sobre el plan de Supabase.
