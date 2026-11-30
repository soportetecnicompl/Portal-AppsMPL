# Multiempresa Incremento 3, PR 1 — Ausencias, permisos e incapacidades

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Sobre las casillas de este archivo (nota del 2026-11-21).** Están todas sin marcar, y el
> trabajo SÍ se hizo y se desplegó. Este plan es anterior a la regla de marcado, que se escribió
> y se puso a prueba en `2026-11-20-frente-b-fugas.md`: al mergear una tarea se marcan sus
> casillas en el mismo commit, y un guardián lo comprueba. No se marcan hacia atrás porque sería
> falsa precisión — hoy nadie puede decir qué casilla se cerró con qué commit. Lo que sí hay,
> y es lo que vale consultar, es el estado real: `docs/operacion/migraciones-corridas.md` para
> las migraciones y `PENDIENTES.md` para los hallazgos.

**Goal:** que las seis tablas del dominio de ausencias lleven `empresa_id` y que ninguna consulta sobre ellas pueda devolver una fila de otra empresa.

**Architecture:** el mismo camino que el Incremento 2, ya probado: la columna entra con un `DEFAULT` temporal para que el código viejo siga funcionando entre el SQL y el merge; las 69 consultas pasan por `clienteConAmbito`; el guardián estricto prohíbe el `.from()` directo. Lo nuevo de este PR es que en RRHH hay **dos** filtros encadenados —Ámbito recorta de qué empresas, Alcance de qué personas— y que dos procesos de cron leen estas tablas a propósito sobre todo el grupo.

**Tech Stack:** Next.js 15 (App Router, Server Components, Server Actions), TypeScript, Supabase con service role key (sin RLS), zod 4, vitest.

**Spec:** `docs/superpowers/specs/2026-09-10-multiempresa-design.md` — §3.6 (Ámbito ∩ Alcance), §4 grupo 1, §9.1 (el cliente), §9.2 (el guardián), §10 (Incremento 3), §11 (despliegue).

## Global Constraints

- **No hay RLS en ningún módulo.** Todo consulta con la service role key, así que el filtro de empresa vive entero en TypeScript: si una consulta no lo lleva, no hay segunda línea de defensa.
- **`clienteConAmbito` (`lib/empresas/cliente.ts`) es la única puerta** a una tabla con `empresa_id`. Verbos: `tabla`, `insertar`, `insertarEnEmpresa`, `escribir`, `borrar`.
- **Un `update`/`delete` acotado que no toca ninguna fila devuelve `error: null`** en PostgREST — éxito silencioso. Toda escritura acotada cuenta filas y pasa por `errorDeEscrituraAcotada` (`lib/empresas/escritura.ts`).
- **No se puede escribir en consolidado.** `empresaParaEscribir(ambito)` lanza con `tipo: 'varias'`; el mensaje es «No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar».
- **El ámbito sale del guard y de ningún otro lado.** `requireRrhhPerms()` lo devuelve; nunca de una cookie leída a mano.
- **Las migraciones se aplican a mano** en el SQL Editor de Supabase, y el SQL va **antes** del merge. Probar con Docker Postgres: fixture + 3 corridas seguidas + camino de datos sucios.
- **Español** en identificadores nuevos, comentarios, mensajes de interfaz y de commit.
- **El texto de los mensajes de error existentes no cambia** en este PR: hay tests que los fijan.

## Review Focus

Cinco cosas que el diseño implica, que ninguna tarea ejercita por sí sola, y que muerden a una persona real. Cada una tiene su test en la tarea dueña del código.

1. **El cron con cero empresas activas.** `ambitoVarias([])` ya lanza desde el Incremento 1 —comprobado al planificar— así que el riesgo no es que degrade a «sin filtro» sino que la corrida diaria reviente con un mensaje que no se entiende, o peor, que alguien la «arregle» capturando la excepción y dejando el cron mudo. Tiene que fallar fuerte y decir que es configuración. — Task 8.
2. **Crear o aprobar en consolidado** tiene que fallar con el mensaje del guard, no con un 500 ni con una fila escrita en la empresa equivocada. — Task 4.
3. **Un comentario cuyo padre es de otra empresa** no debe listarse ni poder crearse, aunque se conozca el id del padre. — Task 6.
4. **El cron de avisos** corre sobre el grupo entero: el renglón de `rrhh_avisos_enviados` va en la empresa **de la persona avisada**, no en una empresa «activa» que ahí no existe. — Task 8.
5. **Aprobar una solicitud que ya no está en tu ámbito** (te la movieron, o cambiaste de empresa activa entre que cargó la pantalla y apretaste) debe decir que no existe o está fuera de tu ámbito, nunca reportar éxito sin haber tocado nada. — Task 4.

---

## Alcance medido

Contado sobre `main` en `d35ad7d`. **69 consultas de producción en 20 archivos**, sobre seis tablas. Cero joins embebidos: a diferencia del Incremento 2 (36), estas seis siempre se consultan de frente.

| Tabla | Consultas |
|---|---|
| `rrhh_ausencias` | 24 |
| `rrhh_solicitudes` | 18 |
| `rrhh_incapacidades` | 12 |
| `rrhh_comentarios` | 7 |
| `rrhh_avisos_enviados` | 4 |
| `rrhh_periodos_vacaciones` | 4 |

El mapa exacto archivo→tabla está en cada tarea. **Cada tarea de migración empieza con su propio `grep`**: en los Incrementos 1 y 2 mis listas de archivos quedaron incompletas seis veces, y la peor costó tres rondas de arreglos.

## Estructura de archivos

**Se crean:**

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20261101000000_rrhh_ausencias_empresa.sql` | La columna en las seis tablas, el backfill desde la persona, NOT NULL, el `DEFAULT` temporal y los índices |
| `supabase/migrations/20261101000001_rrhh_ausencias_empresa_quitar_default.sql` | Quita los seis defaults. **Corre DESPUÉS del merge** |
| `supabase/migrations/verificar-20261101-rrhh-ausencias.sql` | Verificador de solo lectura |
| `lib/rrhh/ambito-ausencias.test.ts` | Que cada archivo del dominio escribe con ámbito y cuenta filas |

**Se modifican:** `lib/empresas/tablas.ts` (las seis tablas y las exenciones), los 20 archivos del mapa, y `PENDIENTES.md`.

---

### Task 1: La migración

**Files:**
- Create: `supabase/migrations/20261101000000_rrhh_ausencias_empresa.sql`
- Create: `supabase/migrations/20261101000001_rrhh_ausencias_empresa_quitar_default.sql`
- Create: `supabase/migrations/verificar-20261101-rrhh-ausencias.sql`

**Interfaces:**
- Produce: la columna `empresa_id uuid not null references rrhh_empresas(id)` en `rrhh_ausencias`, `rrhh_solicitudes`, `rrhh_incapacidades`, `rrhh_periodos_vacaciones`, `rrhh_comentarios`, `rrhh_avisos_enviados`.

- [ ] **Step 1: Escribir `20261101000000_rrhh_ausencias_empresa.sql`**

En este orden, y cada paso con `if not exists` / `if exists` para que corra tres veces seguidas:

1. `alter table ... add column if not exists empresa_id uuid references rrhh_empresas(id)` en las seis, **nullable todavía**.
2. Backfill de las cinco que tienen persona (`rrhh_ausencias`, `rrhh_solicitudes`, `rrhh_incapacidades`, `rrhh_periodos_vacaciones`, `rrhh_avisos_enviados`): `update t set empresa_id = e.empresa_id from employees e where e.id = t.employee_id and t.empresa_id is null`.
3. Backfill de `rrhh_comentarios`, que no tiene persona: sale del padre que venga con valor — `rrhh_solicitudes` por `solicitud_id`, `rrhh_incapacidades` por `incapacidad_id`. Dos `update`, uno por padre.
4. **Preflight antes del NOT NULL:** un `do $$` que cuenta las filas que quedaron en null por tabla y `raise exception` con los conteos si hay alguna. Abortar acá deja la base intacta; descubrirlo en el `set not null` la deja a medias.
5. `alter table ... alter column empresa_id set not null` en las seis.
6. **`alter table ... alter column empresa_id set default (select id from rrhh_empresas where es_principal)`** en las seis. Es temporal y es lo que impide que el código viejo —que no manda `empresa_id`— tumbe cada alta entre que corrés el SQL y mergeás. En el Incremento 2 esto fue un Critical de la revisión final por no estar.
7. `create index if not exists <tabla>_empresa_idx on <tabla> (empresa_id)` en las seis.

- [ ] **Step 2: Escribir el verificador `verificar-20261101-rrhh-ausencias.sql`**

Solo lectura, una fila por comprobación con una columna `resultado` que diga `OK` o `FALLA`: la columna existe y es `not null` en las seis; cero filas con `empresa_id` nulo; cero filas cuyo `empresa_id` difiera del de su `employee_id`; cero comentarios cuyo `empresa_id` difiera del de su padre; los seis índices existen; y —informativo— el conteo de filas por empresa y tabla.

- [ ] **Step 3: Escribir `20261101000001_..._quitar_default.sql`**

Seis `alter table ... alter column empresa_id drop default`, con un comentario que diga que corre **después** del merge y por qué el default existió.

- [ ] **Step 4: Probarlas con Docker Postgres**

No alcanza con leerlas. Levantar Postgres en Docker, crear un fixture con las seis tablas, `employees`, `rrhh_empresas` y filas de dos empresas, y comprobar:

| Escenario | Esperado |
|---|---|
| Corrida limpia, 3 veces seguidas | idempotente, mismo resultado |
| Una fila con `employee_id` que no existe en `employees` | el preflight **aborta** con el conteo, y la tabla conserva su estado |
| Un comentario sin ningún padre con valor | lo mismo |
| Con el default puesto, `insert` sin `empresa_id` | funciona, y la fila queda en la empresa principal |
| Después de la de quitar el default, el mismo `insert` | **falla** con `null value in column "empresa_id"` |

Pegar la salida en el reporte: el resultado de la última fila es la evidencia de que el orden de despliegue es correcto.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/
git commit -m "feat(multiempresa): empresa_id en las seis tablas de ausencias"
```

---

### Task 2: Registrar las tablas y encadenar Ámbito ∩ Alcance

**Files:**
- Modify: `lib/empresas/tablas.ts`
- Test: `lib/empresas/tablas.test.ts`

**Interfaces:**
- Consume: `TABLAS_CON_EMPRESA`, `ARCHIVOS_EXENTOS`, `TablaConEmpresa` de `lib/empresas/tablas.ts`.
- Produce: las seis tablas aceptadas por `db.tabla(...)` en todo el repo.

- [ ] **Step 1: Escribir el test que falla**

En `lib/empresas/tablas.test.ts`, agregar al bloque que ya verifica la lista:

```ts
it('las seis tablas del dominio de ausencias llevan ámbito', () => {
  for (const t of ['rrhh_ausencias', 'rrhh_solicitudes', 'rrhh_incapacidades',
                   'rrhh_periodos_vacaciones', 'rrhh_comentarios', 'rrhh_avisos_enviados']) {
    expect(TABLAS_CON_EMPRESA, t).toContain(t)
  }
})
```

- [ ] **Step 2: Correrlo y verlo fallar**

Run: `npx vitest run lib/empresas/tablas.test.ts`
Expected: FAIL — las seis faltan en la lista.

- [ ] **Step 3: Agregar las seis a `TABLAS_CON_EMPRESA`**

Con un comentario de bloque que diga de qué dominio son y que entraron en el Incremento 3, igual que los bloques de Pulse, Trámites y Casos que ya están.

- [ ] **Step 4: Correr el test y el guardián**

Run: `npx vitest run lib/empresas/tablas.test.ts && npx tsc --noEmit`
Expected: el test nuevo PASA. **El guardián estricto va a empezar a denunciar los 20 archivos** — esperado: las tareas 3 a 8 los migran. Anotar los 20 en `ARCHIVOS_EXENTOS` con su conteo de consultas y el comentario «lo migra la Task N de este plan», y quitarlos uno por uno a medida que se migren. La Task 9 verifica que no quede ninguno.

- [ ] **Step 5: Commit**

```bash
git add lib/empresas/tablas.ts lib/empresas/tablas.test.ts
git commit -m "feat(multiempresa): las seis tablas de ausencias entran al guardian"
```

---

### Task 3: Solicitudes — lectura (`solicitudes.ts`)

**Files:**
- Modify: `lib/rrhh/solicitudes.ts` — 2 de `rrhh_solicitudes`, 3 de `rrhh_ausencias`
- Test: `lib/rrhh/solicitudes.test.ts`

**Interfaces:**
- Consume: `clienteConAmbito(ambito)` → `db.tabla(tabla, columnas)`; `aplicarAlcance(q, alcance)` de `lib/rrhh/alcance.ts`.
- Produce: `getSolicitudes(ambito: Ambito, alcance: Alcance, filtros)` y `getAusenciasDelRango(ambito: Ambito, alcance: Alcance, desde: string, hasta: string)` — **el ámbito va primero**, por delante del alcance, y ése es el orden en todo el PR.

- [ ] **Step 1: Empezar por el `grep`**

Run: `grep -n "from('rrhh_solicitudes'\|from('rrhh_ausencias'" lib/rrhh/solicitudes.ts`
Confirmar que son 5. (El archivo tiene una sexta consulta a `rrhh_feriados`, que **no** es de este PR: dejarla como está.) Si aparecen más, el plan está desactualizado: migrarlas todas igual y decirlo en el reporte.

- [ ] **Step 2: Escribir los tests que fallan**

Dos casos por función, con el doble de prueba que ya usa el módulo:

```ts
it('getSolicitudes pide las solicitudes de la empresa del ámbito', async () => {
  // con ambito { tipo: 'una', empresaId: 'A' }, el builder registra eq('empresa_id', 'A')
})
it('getSolicitudes en consolidado pide las empresas de la lista, no todas', async () => {
  // con { tipo: 'varias', empresaIds: ['A','B'] }, registra in('empresa_id', ['A','B'])
})
```

Y los dos equivalentes para `getAusenciasDelRango`. Más uno que fija el encadenado:

```ts
it('el alcance se aplica ADEMÁS del ámbito, no en vez de él', async () => {
  // con alcance de equipo y ámbito de una empresa, el builder registra los DOS filtros
})
```

- [ ] **Step 3: Correrlos y verlos fallar**

Run: `npx vitest run lib/rrhh/solicitudes.test.ts`

- [ ] **Step 4: Migrar las cinco consultas**

Cambiar `getSupabase()` por `clienteConAmbito(ambito)` y `.from(t)` por `db.tabla(t, columnas)`. El join embebido `empleado:employees(...)` se queda como está: cuelga de una fila que ya viene filtrada.

**Y actualizar a TODOS los llamadores en esta misma tarea** — la firma cambia, así que dejarlos para después rompe el build en medio del plan.

**Derivá la lista vos mismo; no confíes en ninguna lista escrita acá.** En este proyecto las listas de archivos escritas a mano salieron incompletas siete veces, la última al planificar esta misma tarea. El comando:

```bash
grep -rln "getAusenciasDelRango\|getSolicitudes" lib/ app/ --include="*.ts" --include="*.tsx" | grep -v "\.test\."
```

Al planificar daba ocho archivos además de `solicitudes.ts`, entre ellos tres páginas y `lib/rrhh/analitica/analitica-server.ts`, que ninguna otra tarea toca. Si tu `grep` da más, migralos igual y decilo en el reporte.

En los llamadores solo cambia la llamada: el ámbito sale de `requireRrhhPerms()`, que ya tienen a mano. Si alguno no lo tiene —una función pura que recibe solo `alcance`—, propagá el parámetro hacia arriba hasta donde sí haya guard, y anotalo en el reporte.

- [ ] **Step 5: Correr tests y `tsc`**

Run: `npx vitest run lib/rrhh/ && npx tsc --noEmit`
Expected: PASS y `tsc` limpio. **Correr `tsc` siempre:** vitest transpila con esbuild y no comprueba tipos, así que una tarea puede quedar verde con el build roto.

- [ ] **Step 6: Commit**

```bash
git add lib/rrhh/solicitudes.ts lib/rrhh/solicitudes.test.ts
git commit -m "feat(multiempresa): las lecturas de solicitudes llevan ambito"
```

---

### Task 4: Solicitudes — escritura (`solicitudes-actions.ts`, `boleta-actions.ts`)

**Files:**
- Modify: `lib/rrhh/solicitudes-actions.ts` — 3 de `rrhh_solicitudes`, 5 de `rrhh_ausencias`, 1 de `rrhh_periodos_vacaciones`
- Modify: `lib/rrhh/boleta-actions.ts` — 1 de `rrhh_incapacidades`
- Test: `lib/rrhh/solicitudes-actions.test.ts`

**Interfaces:**
- Consume: `db.insertar(tabla, fila, sujeto)`, `db.escribir(tabla, id, cambios, sujeto)`, `db.borrar(tabla, id, sujeto)`.
- Produce: nada que otra tarea consuma.

- [ ] **Step 1: `grep` primero**

Run: `grep -n "from('rrhh_ausencias'\|from('rrhh_solicitudes'\|from('rrhh_incapacidades'\|from('rrhh_periodos_vacaciones'\|from('rrhh_comentarios'\|from('rrhh_avisos_enviados'" lib/rrhh/solicitudes-actions.ts lib/rrhh/boleta-actions.ts`
Esperado: **9** en el primero, **1** en el segundo. (El `grep` va acotado a las seis tablas de este PR: `from('rrhh_` a secas matchea tablas que migra el PR 2 y los conteos no cuadran.)

- [ ] **Step 2: Escribir los tests que fallan**

```ts
it('crear una solicitud en consolidado no escribe y explica por qué', async () => {
  // ambito { tipo: 'varias' } → el error menciona elegir una empresa; cero inserts
})
it('aprobar una solicitud fuera del ámbito no reporta éxito', async () => {
  // el update acota y toca 0 filas → error "no existe o está fuera de tu ámbito", no { ok: true }
})
it('la solicitud nueva se crea en la empresa del ámbito', async () => {
  // la fila insertada lleva empresa_id del ámbito, aunque el llamador mande otro
})
```

El tercero cubre que `insertar` ignora un `empresa_id` que venga en los datos: la implementación lo pisa, y el test lo fija.

- [ ] **Step 3: Correrlos y verlos fallar**

Run: `npx vitest run lib/rrhh/solicitudes-actions.test.ts`

- [ ] **Step 4: Migrar las 10 consultas**

Lecturas con `db.tabla`, altas con `db.insertar`, modificaciones con `db.escribir`, bajas con `db.borrar`. Ninguna escritura queda con `.from()` ni cuenta filas a mano: los verbos ya lo hacen.

- [ ] **Step 5: Correr tests y `tsc`**

Run: `npx vitest run lib/rrhh/ && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add lib/rrhh/solicitudes-actions.ts lib/rrhh/boleta-actions.ts lib/rrhh/solicitudes-actions.test.ts
git commit -m "feat(multiempresa): las escrituras de solicitudes llevan ambito"
```

---

### Task 5: Incapacidades (`incapacidades-server.ts`, `incapacidades-actions.ts`)

**Files:**
- Modify: `lib/rrhh/incapacidades-server.ts` — 3 de `rrhh_incapacidades`, 1 de `rrhh_ausencias`
- Modify: `lib/rrhh/incapacidades-actions.ts` — 6 de `rrhh_incapacidades`, 3 de `rrhh_ausencias`
- Test: `lib/rrhh/incapacidades.test.ts`

**Interfaces:**
- Consume: lo mismo que las tareas 3 y 4.
- Produce: las funciones del módulo con `ambito: Ambito` como primer parámetro.

- [ ] **Step 1: `grep` primero**

Run: `grep -n "from('rrhh_ausencias'\|from('rrhh_solicitudes'\|from('rrhh_incapacidades'\|from('rrhh_periodos_vacaciones'\|from('rrhh_comentarios'\|from('rrhh_avisos_enviados'" lib/rrhh/incapacidades-server.ts lib/rrhh/incapacidades-actions.ts`
Esperado: 4 y 9. (Acotado a las seis tablas: `from('rrhh_` a secas matchea tablas del PR 2.)

- [ ] **Step 2: Escribir los tests que fallan**

Uno de lectura con ámbito, uno de encadenado con alcance, y uno de escritura:

```ts
it('registrar una incapacidad crea TAMBIÉN la ausencia en la misma empresa', async () => {
  // las dos filas llevan el mismo empresa_id: una incapacidad que genera una ausencia
  // de otra empresa es exactamente el cruce que este incremento existe para impedir
})
```

- [ ] **Step 3: Correrlos y verlos fallar**

Run: `npx vitest run lib/rrhh/incapacidades.test.ts`

- [ ] **Step 4: Migrar las 13 consultas**

- [ ] **Step 4b: La lectura de incapacidades de la analítica, que el guardián no ve**

`lib/rrhh/analitica/analitica-server.ts` lee `rrhh_incapacidades` a través de un helper genérico `leer(tabla, ...)` con el nombre de la tabla **en una variable**. El guardián es textual: no la ve, y el conteo final de la Task 9 daría cero con esa lectura intacta.

Hoy no hay fuga —filtra en memoria con `soloDelConjunto(data, ids)` y esos `ids` salen de `getColaboradores(ambito, alcance)`, que sí lleva ámbito—, pero es una defensa indirecta que ninguna herramienta puede verificar, y es la misma clase de camino especial por el que se escapó un dato en el Incremento 1.

Cambiá **solo** la llamada de `rrhh_incapacidades` por una lectura con `clienteConAmbito(ambito).tabla('rrhh_incapacidades', COLUMNAS_INCAPACIDAD)`, con los mismos filtros y el mismo `aplicarAlcance`. Las otras tres tablas que pasan por `leer()` (`rrhh_contratos`, `rrhh_evaluaciones`, `rrhh_procesos`) son del PR 2: **no las toques**, y dejá el helper para ellas.

Agregá `lib/rrhh/analitica/analitica-server.ts` a `ARCHIVOS_EXENTOS` con el conteo real de lo que le quede y el motivo: que el helper genérico se migra en el PR 2.

- [ ] **Step 5: Correr tests y `tsc`**

Run: `npx vitest run lib/rrhh/ && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add lib/rrhh/incapacidades-server.ts lib/rrhh/incapacidades-actions.ts lib/rrhh/incapacidades.test.ts
git commit -m "feat(multiempresa): incapacidades con ambito, y su ausencia en la misma empresa"
```

---

### Task 6: Comentarios, que es la tabla difícil

**Files:**
- Modify: `lib/rrhh/comentarios-server.ts` — 3
- Modify: `lib/rrhh/comentarios-actions.ts` — 3
- Modify: `lib/rrhh/tramites/tramites-actions.ts` — 1
- Test: `lib/rrhh/comentarios.test.ts`

**Interfaces:**
- Consume: `db.tabla('rrhh_comentarios', ...)`, `db.insertar`.
- Produce: nada que otra tarea consuma.

**Por qué va aparte:** `rrhh_comentarios` es polimórfica —FK anulables a `rrhh_solicitudes` y a `rrhh_incapacidades`, y el padre real es el que venga con valor—. El diseño original la filtraba por el padre; **se derogó el 2026-11-01: lleva `empresa_id` propia**, como el resto. Resolver el padre en cada consulta es el camino especial que este diseño ya aprendió a evitar.

- [ ] **Step 1: `grep` primero**

Run: `grep -rn "from('rrhh_comentarios'" lib/ app/`
Esperado: 7, en tres archivos.

- [ ] **Step 2: Escribir los tests que fallan**

```ts
it('no lista comentarios de un padre de otra empresa, aunque se sepa su id', async () => {
  // pedir los comentarios de una solicitud de la empresa B con ámbito de A devuelve []
})
it('el comentario nuevo hereda la empresa del ámbito, no la del padre que mandaron', async () => {
  // insertar con ámbito de A deja empresa_id = A
})
it('comentar en consolidado no escribe', async () => {})
```

- [ ] **Step 3: Correrlos y verlos fallar**

Run: `npx vitest run lib/rrhh/comentarios.test.ts`

- [ ] **Step 4: Migrar las 7 consultas**

El filtro por `solicitud_id` / `incapacidad_id` se queda **además** del de empresa: identifica de qué hilo es el comentario. El de empresa es el que impide el cruce.

- [ ] **Step 5: Correr tests y `tsc`**

Run: `npx vitest run lib/rrhh/ && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add lib/rrhh/comentarios-server.ts lib/rrhh/comentarios-actions.ts lib/rrhh/tramites/tramites-actions.ts lib/rrhh/comentarios.test.ts
git commit -m "feat(multiempresa): comentarios con columna propia en vez del padre"
```

---

### Task 7: Saldos, permisos guiados y trámites

**Files:**
- Modify: `lib/rrhh/saldo-server.ts` — 2 `rrhh_ausencias`, 2 `rrhh_periodos_vacaciones`, 1 `rrhh_solicitudes`
- Modify: `lib/rrhh/tramites/permiso-server.ts` — 6 `rrhh_ausencias`
- Modify: `lib/rrhh/permisos-guiado/etapas-server.ts` — 3 `rrhh_solicitudes`, 2 `rrhh_ausencias`
- Modify: `lib/rrhh/permisos-guiado/guiadas-server.ts` — 1 y 1
- Modify: `lib/rrhh/permisos-guiado/guiadas-actions.ts` — 2 `rrhh_solicitudes`
- Modify: `lib/rrhh/permisos-guiado/pendientes.ts` — 2 `rrhh_solicitudes`
- Modify: `lib/rrhh/permisos-guiado/ausencias-server.ts` — 1 `rrhh_ausencias`
- Modify: `app/portales/rrhh/vacaciones/carga/page.tsx` — 1 `rrhh_periodos_vacaciones`
- Test: `lib/rrhh/saldo-server.test.ts`, `lib/rrhh/permisos-guiado/etapas-server.test.ts`

**Interfaces:**
- Consume: lo mismo que las tareas anteriores.
- Produce: nada que otra tarea consuma.

- [ ] **Step 1: `grep` primero**

Run: `grep -rn "from('rrhh_ausencias'\|from('rrhh_solicitudes'\|from('rrhh_periodos_vacaciones'" lib/rrhh/saldo-server.ts lib/rrhh/tramites/permiso-server.ts lib/rrhh/permisos-guiado/ app/portales/rrhh/vacaciones/carga/page.tsx | grep -v eventos-server`
Esperado: **24**.

**`lib/rrhh/permisos-guiado/eventos-server.ts` NO es de esta tarea** —lo migra la Task 8 junto con el otro cron— y por eso el `grep` lo excluye. Si lo migrás acá, las dos tareas chocan sobre el mismo archivo.

- [ ] **Step 2: Escribir los tests que fallan**

El de saldos importa más que los otros porque el saldo es un número que la gente usa para decidir:

```ts
it('el saldo cuenta solo las ausencias de la empresa del ámbito', async () => {
  // con ausencias de A y de B para la misma persona, el saldo de A ignora las de B
})
```

Y uno por cada archivo de permisos guiados que lea: que el builder registra el filtro de empresa.

- [ ] **Step 3: Correrlos y verlos fallar**

Run: `npx vitest run lib/rrhh/saldo-server.test.ts lib/rrhh/permisos-guiado/`

- [ ] **Step 4: Migrar las 24 consultas**

`app/portales/rrhh/vacaciones/carga/page.tsx` es un Server Component: el ámbito sale de `requireRrhhPerms()`, igual que en el resto de las páginas.

- [ ] **Step 5: Correr tests y `tsc`**

Run: `npx vitest run lib/rrhh/ && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add lib/rrhh/saldo-server.ts lib/rrhh/tramites/permiso-server.ts lib/rrhh/permisos-guiado/ app/portales/rrhh/vacaciones/carga/page.tsx lib/rrhh/saldo-server.test.ts
git commit -m "feat(multiempresa): saldos, permisos guiados y tramites con ambito"
```

---

### Task 8: Los dos cron, el buscador y los pendientes

**Files:**
- Modify: `lib/rrhh/avisos-server.ts` — 4 `rrhh_avisos_enviados`
- Modify: `lib/rrhh/permisos-guiado/eventos-server.ts` — 2 `rrhh_solicitudes`
- Modify: `lib/rrhh/pendientes-server.ts` — 1 `rrhh_solicitudes`, 1 `rrhh_incapacidades`
- Modify: `lib/rrhh/buscador-server.ts` — 1 `rrhh_solicitudes`, 1 `rrhh_incapacidades`
- Test: `lib/rrhh/avisos-server.test.ts`

**Interfaces:**
- Consume: `ambitoVarias(ids: string[])` de `lib/empresas/ambito.ts`; `getEmpresas()` de `lib/empresas/queries.ts`; `db.insertarEnEmpresa(tabla, empresaId, fila, sujeto)`.
- Produce: nada que otra tarea consuma.

**La decisión que esta tarea toma.** Hoy `correrAvisosDeVencimiento(hoy, null)` y la cola de eventos leen con `.from()` crudo y exención, porque el cron no tiene empresa activa y `clienteConAmbito` no tiene modo «sin filtro». **Dejan de ser excepciones:** construyen un ámbito del grupo entero con `ambitoVarias((await getEmpresas()).map(e => e.id))` y entran por la misma puerta. Ya hay precedente exacto en el repo — `lib/rrhh/casos/avisos-casos-server.ts:136` lo hace así. Gana que no queda ningún `.from()` suelto sobre estas tablas y que el día que una empresa se desactive, el cron deja de avisarle sin que nadie toque el código.

- [ ] **Step 1: `grep` primero**

Run: `grep -n "from('rrhh_ausencias'\|from('rrhh_solicitudes'\|from('rrhh_incapacidades'\|from('rrhh_periodos_vacaciones'\|from('rrhh_comentarios'\|from('rrhh_avisos_enviados'" lib/rrhh/avisos-server.ts lib/rrhh/permisos-guiado/eventos-server.ts lib/rrhh/pendientes-server.ts lib/rrhh/buscador-server.ts`
Esperado: **10** (4 + 2 + 2 + 2). Acotado a las seis tablas: `avisos-server.ts` y `eventos-server.ts` consultan además tablas que no son de este PR.

- [ ] **Step 2: Escribir los tests que fallan**

```ts
it('el aviso queda registrado en la empresa de la PERSONA avisada, no en una activa', async () => {
  // con ámbito de grupo (A y B) y una persona de B, la fila de rrhh_avisos_enviados lleva B
})
it('el cron arma su ámbito con las empresas ACTIVAS, no con todas', async () => {
  // una empresa desactivada no entra en la lista
})
it('el buscador no encuentra solicitudes de otra empresa', async () => {})

it('sin empresas activas el cron falla fuerte, no se queda mudo', async () => {
  // getEmpresas() devuelve [] → ambitoVarias lanza "un usuario sin empresas no entra
  // al módulo". El cron NO lo captura: una corrida diaria que no avisa a nadie y no
  // se queja es peor que una que falla, porque nadie se entera en meses
})
```

- [ ] **Step 3: Correrlos y verlos fallar**

Run: `npx vitest run lib/rrhh/avisos-server.test.ts`

- [ ] **Step 4: Migrar las 10 consultas**

El `insert` de `rrhh_avisos_enviados` va con **`insertarEnEmpresa`**, no con `insertar`: en el cron el ámbito es `varias` y `insertar` lanzaría —correctamente— porque no hay empresa activa. La empresa sale de la fila de la persona avisada. Es el mismo caso que la bitácora en el Incremento 2, donde el `insertar` normal fue un Critical de la revisión final.

- [ ] **Step 5: Correr tests y `tsc`**

Run: `npx vitest run lib/rrhh/ && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add lib/rrhh/avisos-server.ts lib/rrhh/permisos-guiado/eventos-server.ts lib/rrhh/pendientes-server.ts lib/rrhh/buscador-server.ts lib/rrhh/avisos-server.test.ts
git commit -m "feat(multiempresa): los dos cron entran por la misma puerta que el resto"
```

---

### Task 9: Cerrar el guardián

**Files:**
- Modify: `lib/empresas/tablas.ts` — quitar las exenciones que la Task 2 dejó
- Create: `lib/rrhh/ambito-ausencias.test.ts`
- Modify: `PENDIENTES.md`

**Interfaces:**
- Consume: `ARCHIVOS_EXENTOS`.
- Produce: cero `.from()` directo sobre las seis tablas en todo el repo.

- [ ] **Step 1: Escribir el test que falla**

`lib/rrhh/ambito-ausencias.test.ts`, del mismo molde que `lib/rrhh/ambito-escrituras.test.ts` que ya existe: por cada uno de los 20 archivos del dominio, que el fuente no contenga `from('rrhh_ausencias'` ni las otras cinco.

Y en `lib/empresas/tablas.test.ts`, que ninguna exención mencione «lo migra la Task».

- [ ] **Step 2: Correrlos**

Run: `npx vitest run lib/rrhh/ambito-ausencias.test.ts lib/empresas/tablas.test.ts`
Expected: FAIL si quedó alguno sin migrar — que es justamente para lo que sirve.

- [ ] **Step 3: Bajar las exenciones y migrar lo que haya quedado**

**No todas se borran.** Cuatro archivos ya tenían una exención permanente de antes de este plan, y la Task 2 le sumó la parte temporal al mismo número. Esos cuatro se **decrementan**:

| Archivo | Está en | Baja a |
|---|---|---|
| `lib/rrhh/avisos-server.ts` | 5 | 1 |
| `lib/rrhh/saldo-server.ts` | 6 | 1 |
| `lib/rrhh/permisos-guiado/guiadas-server.ts` | 3 | 1 |
| `lib/rrhh/permisos-guiado/eventos-server.ts` | 5 | 3 |

Borrarlos enteros hace que el guardián denuncie esos archivos por sus consultas legítimas. Las otras 16 entradas sí se borran completas. Y a `lib/rrhh/analitica/analitica-server.ts`, que la Task 5 agregó, no se le toca el número: su helper genérico se migra en el PR 2.

- [ ] **Step 4: La verificación completa**

Run: `npx tsc --noEmit && npm run lint && npx vitest run`

Y el conteo final, que es lo único que prueba que no quedó ninguna afuera:

```bash
grep -rn "from('rrhh_ausencias'\|from('rrhh_solicitudes'\|from('rrhh_incapacidades'\|from('rrhh_periodos_vacaciones'\|from('rrhh_comentarios'\|from('rrhh_avisos_enviados'" lib/ app/ components/ | grep -v '\.test\.' | wc -l
```

Esperado: **0**. Las 69 (5+10+13+7+24+10) pasaron por `clienteConAmbito`.
Expected: `tsc` limpio, lint en 0 errores, y la suite con los **4 fallos preexistentes de `lib/rrhh/edicion*`** y ninguno más. Esos 4 fallan en `main` desde antes: no son de este PR.

- [ ] **Step 5: Anotar el despliegue en `PENDIENTES.md`**

El orden, que es el riesgo operativo más grande de este PR:

1. `20261101000000_rrhh_ausencias_empresa.sql` — **antes** del merge
2. `verificar-20261101-rrhh-ausencias.sql` — leer la salida
3. Merge
4. **El verificador otra vez**, antes de quitar el default: es el único control sobre las filas que el default pudo atribuir a la empresa principal durante la ventana
5. `20261101000001_..._quitar_default.sql` — **después** del merge

Y aclarar una contradicción entre dos documentos que ya existen: la cabecera de `quitar_default` dice que si los chequeos #4 o #5 dan FALLA hay que corregir esas filas, mientras que los comentarios «CADUCA» del verificador dicen que desde el primer traslado del Incremento 4 esos chequeos fallan sobre datos sanos y hay que quitarlos, no tocar los datos. Las dos cosas son ciertas en momentos distintos. Escribilo así: **mientras nadie se haya trasladado**, una FALLA ahí es una fila mal atribuida y se corrige; **después del primer traslado**, el chequeo caducó y se quita.

- [ ] **Step 6: Commit**

```bash
git add lib/empresas/tablas.ts lib/rrhh/ambito-ausencias.test.ts lib/empresas/tablas.test.ts PENDIENTES.md
git commit -m "feat(multiempresa): el guardian cubre las seis tablas de ausencias"
```

---

## Lo que este PR NO hace

Queda para el PR 2 del Incremento 3: expediente (`rrhh_contratos`, `rrhh_contratos_documento`, `rrhh_documentos`, `rrhh_movimientos`, `rrhh_historial_laboral`), desempeño (`rrhh_evaluaciones`, `rrhh_evaluacion_respuestas`, `rrhh_amonestaciones`), procesos (`rrhh_procesos`, `rrhh_proceso_tareas`), archivos (`rrhh_carpetas_archivo`, `rrhh_archivos`) y las de empresa (`rrhh_politicas`, `rrhh_plantillas_contrato`). Son **108 consultas** más.

Hasta que ese PR entre, esas pantallas siguen mostrando filas de todo el grupo — igual que hoy, y por el mismo motivo: no se puede filtrar por una columna que todavía no existe.
