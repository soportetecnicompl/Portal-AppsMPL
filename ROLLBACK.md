# Volver atrás un deploy

**Está en la raíz a propósito.** Antes este procedimiento vivía en la línea 1710 de `PENDIENTES.md`,
que tiene 1835 líneas. A las once de la noche, con el portal caído, nadie lo encuentra ahí.

---

## Lo primero, en una línea

> **Revertir el deploy de Vercel NO alcanza, y además rompe cosas.** Hay TRES migraciones que
> quitaron un default que el código viejo necesitaba. Si volvés atrás más allá de ciertos commits,
> tenés que pegar también el reverso correspondiente, o el módulo queda caído en silencio.
> La tercera se armó el **2026-11-30** y es la más reciente: hoy, volver atrás un solo deploy ya
> cae en ella.

---

## Las tres trampas

| Trampa | Desde | Qué rompe si volvés atrás sin el reverso |
|---|---|---|
| **Expediente de RRHH** | 2026-11-30 (`ca31a54`) | Toda alta de contrato, documento del expediente, movimiento, documento de contrato y plantilla |
| **Ausencias de RRHH** | 2026-11-02 (`f054108`) | Toda alta de vacaciones, ausencia, incapacidad, período, comentario y aviso |
| **IT Manager** | 2026-09-11 (`b2690d7`) | Toda alta de equipo, licencia, asignación, ticket y comentario, más cada renglón de bitácora |

La del expediente se armó el 2026-11-30 al correr
`20261121000002_rrhh_expediente_empresa_quitar_default.sql` después del deploy del PR 2A, y se
anotó acá ese mismo día. Su reverso NO es un `reverso-*.sql`: es volver a correr el archivo de
ida, `20261121000001_rrhh_expediente_empresa.sql`, cuyo paso 7 reinstala el default. Y tiene un
**segundo filo** que reponer el default no arregla: ver la sección propia más abajo.

Las tres fallan igual, con el mismo mensaje:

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

### 1. A `ca31a54` (PR #119, 2026-11-30) o posterior

**No hay que hacer nada.** Es el deploy que armó la trampa del expediente: su código escribe
`empresa_id` en las cinco tablas.

### 2. A cualquier commit ANTERIOR a `ca31a54`, incluidos `b266a90`, `d221c7d` y `f054108`

**Esto cambió el 2026-11-30.** Hasta ese día volver a esos tres deployments era inocuo; ya no lo
es, porque su código no escribe `empresa_id` en el expediente y el default ya no está. Volvé a
correr, entero, en el SQL Editor:

```
supabase/migrations/20261121000001_rrhh_expediente_empresa.sql
```

Es idempotente y su paso 7 repone los cinco defaults. Después, el control de plantillas de la
sección «El segundo filo de esta trampa», que reponer el default NO arregla.

### 3. A `d35ad7d` (PR #115, 2026-11-01) o anterior, pero posterior al 2026-09-11

Lo del punto 2, **más** la de ausencias: el código tampoco escribe `empresa_id` en las seis tablas
de ausencias. Pegá también:

```
supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql
```

### 4. A un commit anterior al 2026-09-11

Las tres trampas a la vez. Lo del punto 2, **más** los dos reversos:

```
supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql
supabase/migrations/reverso-20260911000001_reponer_empresa_it_manager.sql
```

---

## Al volver adelante

1. Desplegá el código nuevo.
2. **Pegá otra vez la migración de ida de cada trampa que hayas revertido.** Una por una, la que
   corresponde a lo que pegaste al volver atrás. Si te saltás una, su `empresa_id` se queda con el
   default puesto para siempre, que es exactamente la puerta que el `NOT NULL` vino a cerrar: una
   consulta nueva que se olvide de la empresa deja de fallar y escribe en la principal en silencio.

   | Si al volver atrás pegaste… | …al volver adelante pegá |
   |---|---|
   | `20261121000001_rrhh_expediente_empresa.sql` | `20261121000002_rrhh_expediente_empresa_quitar_default.sql` |
   | `reverso-20261101000001_reponer_default_empresa.sql` | `20261101000001_rrhh_ausencias_empresa_quitar_default.sql` |
   | `reverso-20260911000001_reponer_empresa_it_manager.sql` | `20260911000001_multiempresa_drop_licenses_company.sql` |

   La del expediente **tiene freno**: no corre si no descomentás `set local app.pr2a_desplegado =
   'si'` DENTRO de su `begin`. No es un estorbo, es el freno que existe porque esto ya salió mal el
   2026-11-21; descomentarla acá es correcto, porque el código nuevo ya está sirviendo (paso 1).
3. **Revisá lo que se creó durante la ventana.** Mientras el default estuvo puesto, toda fila nueva
   quedó atribuida a la **empresa principal**, aunque la persona fuera de otra. Eso es justo la
   puerta que el `NOT NULL` vino a cerrar:

```sql
select a.id, a.employee_id, a.empresa_id, e.empresa_id as empresa_de_la_persona
  from rrhh_ausencias a join employees e on e.id = a.employee_id
 where a.empresa_id is distinct from e.empresa_id;
```

(y lo mismo para `rrhh_solicitudes`, `rrhh_incapacidades`, `rrhh_periodos_vacaciones`,
`rrhh_comentarios` y `rrhh_avisos_enviados`).

   **Para las cinco del expediente no corras esa consulta a mano: ya está escrita.** Son los
   **chequeos 4 y 5** de `supabase/migrations/verificar-20261121-rrhh-expediente.sql` —la fila
   contra la empresa de su persona, y el documento de contrato contra la de su contrato—, que la
   cabecera de `20261121000002` llama «el único control sobre eso». Corré ese verificador entero y
   mirá esos dos. Acá importa más que en ausencias: un contrato mal atribuido arrastra al documento
   de contrato que cuelga de él. (Esos dos chequeos **caducan** desde el primer traslado de una
   persona entre empresas, en el Incremento 4: ahí darían FALLA sobre datos sanos.)
4. Corré `supabase/migrations/verificar-estado-base.sql` y anotá el resultado en
   `docs/operacion/migraciones-corridas.md`.

---

## La tercera trampa, en detalle (armada el 2026-11-30)

`20261121000002_rrhh_expediente_empresa_quitar_default.sql` quitó el default temporal de
`empresa_id` en las cinco tablas del expediente. **Corrió el 2026-11-30**, después del deploy del
PR 2A (merge `ca31a54`), con el control previo hecho: el verificador dio 10 OK de 10 con los
chequeos 4 y 5 en cero, y en la corrida siguiente el chequeo 8 pasó a FALLA, que es su prueba.

Esta sección se escribió el día que el archivo nació, cuando la trampa todavía no existía, y se
movió a la tabla de arriba el día que se armó. No es prolijidad: la de IT Manager existía desde el
2026-09-11 y estuvo sin anotar hasta el 2026-11-21, así que durante diez semanas este
procedimiento describía la mitad del peligro.

Qué pasa si volvés atrás: el código viejo se queda sin poder dar de alta un contrato, un documento
del expediente, un movimiento, un documento de contrato ni una plantilla, con el mismo mensaje:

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

## Y una cuarta, idéntica, que llega con el PR 2B

`20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql` hace con las cinco tablas de
desempeño y procesos —`rrhh_evaluaciones`, `rrhh_evaluacion_respuestas`, `rrhh_amonestaciones`,
`rrhh_procesos` y `rrhh_proceso_tareas`— exactamente lo que la tercera hace con el expediente.
**Esta sí sigue sin aplicarse**, así que la tabla de arriba tiene tres trampas y no cuatro.

Se escribe acá desde el día en que el archivo existe, y no el día del deploy, por lo que pasó con
la de IT Manager: existía desde el 2026-09-11 y estuvo sin escribir hasta el 2026-11-21, así que
durante diez semanas este procedimiento describía la mitad del peligro. Una trampa que todavía no
se armó se puede anotar; una que ya se armó, no siempre se recuerda.

Cuando se corra —y eso NO es el día del merge de C-B1: su precondición es que **C-B2 y C-B3 estén
desplegadas**, porque son las que ponen `empresa_id` en las 33 consultas— hay que volver acá y
moverla a la tabla de arriba, igual que la tercera. El reverso es el mismo: volver a correr
`20261130000000_rrhh_desempeno_procesos_empresa.sql`, cuyo paso 7 reinstala el default. Comprobado
contra un Postgres 16 local: tras quitar el default, el insert sin `empresa_id` falla; tras volver
a correr la de ida, el mismo insert pasa y cae en la empresa principal.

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

---

## Lo que el reverso de IT Manager NO recupera

Los valores que `licenses.company` tenía antes del drop. Esa columna se borró y sus datos se fueron
con ella: al reponerla, las filas existentes toman el default `'MPL Asesores'`, que es lo que tenía
desde `20240101000000_init.sql`. Para un rollback de emergencia alcanza —el código viejo vuelve a
poder escribir— pero si alguna licencia tenía otra razón social, se perdió.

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

- **Borrar de Vercel los deployments anteriores a `ca31a54`**, que es la única forma de que nadie
  pueda revertir a uno peligroso por accidente. **Decía `f054108`, y el 2026-11-30 dejó de alcanzar:**
  desde que corrió `20261121000002`, todo deployment anterior a `ca31a54` cae en la trampa del
  expediente, `f054108` incluido. Hacer E5 con el corte viejo dejaría vivos `f054108`, `d221c7d`,
  `b266a90` y `e676d53` —los cuatro peligrosos— con la tarea marcada como cerrada, que es peor que
  no haberla hecho. El corte se mueve cada vez que se arma una trampa: es el commit de la fila de
  más arriba de la tabla. Necesita acceso al tablero de Vercel; desde una sesión de agente da 403.
  Es la tarea `E5` del plan maestro.
- **Un respaldo de la base.** Hoy no hay ninguno: ni `pg_dump` programado, ni PITR documentado.
  Todo esto permite volver atrás un *esquema*; nada permite recuperar *datos* borrados por error.
  Es la tarea `E6`, y necesita una decisión sobre el plan de Supabase.
