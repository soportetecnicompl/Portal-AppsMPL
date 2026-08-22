# RRHH Incremento 1 (Expediente digital) — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El expediente completo del colaborador —identidad, contrato, historial salarial, documentos con vencimiento, dependientes y trayectoria— con la compensación aislada de tal forma que un permiso faltante no la pueda leer, y una ficha 360 que muestre en la misma pantalla lo que RRHH sabe y lo que IT Manager ya tenía.

**Architecture:** Es el incremento donde la compensación entra al sistema, así que el trabajo real no es el CRUD: es el cortafuegos. Todo lo sensible vive en tablas satélite que IT Manager nunca consulta, y la capa de consulta **elige físicamente distintas listas de columnas** según `canSeeCompensation` — el salario no se oculta en la interfaz, no llega al cliente. El tipo que devuelve la consulta es una unión discriminada, así que la interfaz no puede leer un salario sin haber comprobado antes que tiene permiso: lo exige el compilador, igual que el `Alcance` del Incremento 0.

**Tech Stack:** Next.js 15 (App Router, Server Components y server actions), TypeScript, Supabase (PostgREST + Storage, migraciones aplicadas a mano), Tailwind con tokens Merlin, lucide-react, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md` (§5.2 modelo de datos, §6 permisos, §9 Incremento 1, §12.3 requisitos del demo de Legadmi)

**Depende de:** `docs/superpowers/plans/2026-08-21-rrhh-incremento-0.md`. **Las cuatro migraciones del Incremento 0 tienen que estar aplicadas en la nube antes de aplicar las de este.**

## Global Constraints

Heredadas del Incremento 0 y siguen vigentes: rama `claude/hr-module-brainstorm-7kw9dg`, nunca `main`; commits como `MPL Soporte Tecnico <soportetecnico@mpl.hn>`; todo en español; tokens Merlin y nunca colores Tailwind por defecto; migraciones idempotentes aplicadas a mano; `supabase/schema.sql` no se toca; nada bajo `app/api/rrhh/*`; verificación con `npm test`, `npx tsc --noEmit` y `npm run build`, en ese orden, y **nunca `npm run lint`**.

**Línea base a preservar:** al cerrar el Incremento 0 eran **182 tests en verde** y `tsc --noEmit` exit 0.

Y estas, propias de este incremento:

- **El cortafuegos de compensación es la regla que no se negocia.** Ninguna consulta de `lib/rrhh/` puede devolver una columna de compensación sin que el llamador haya demostrado el permiso. No se implementa ocultando en la interfaz: se implementa **eligiendo columnas distintas en el `select`**. Lo que no se pide, no viaja.
- **`select('*')` sigue prohibido en `lib/rrhh/`**, y en este incremento con más razón: las tablas nuevas contienen salarios y cuentas bancarias.
- **IT Manager no se toca.** Ninguna tarea de este incremento modifica `lib/it-manager/*`, `components/it-manager/*` ni `app/portales/it-manager/*`. La ficha 360 **lee** de sus tablas; no cambia su código.
- **Ninguna columna sensible entra a `employees`.** Si una tarea parece necesitarlo, la respuesta es una tabla satélite.
- **Los archivos van a un bucket privado**, con el patrón de `reclamo_adjuntos`: RLS activada sin políticas, `grant` solo a `service_role`, y el bucket con `public = false`. Un documento de identidad o un contrato laboral no es menos sensible que un adjunto médico.
- **Toda server action llama al guard antes de tocar la base**, y las de compensación exigen además `canSeeCompensation` (para leer) o `canEdit` + `canSeeCompensation` (para escribir). Una server action es un endpoint HTTP: el layout no la protege.

### Qué se considera compensación

Es la lista cerrada que el cortafuegos protege. Cualquier columna nueva que caiga en esta definición se agrega aquí **y** a la constante correspondiente, o el test falla.

| Dato | Dónde vive | Por qué es compensación |
|---|---|---|
| `salario_base`, `moneda` | `rrhh_contratos` | Es el salario. |
| `banco`, `cuenta_bancaria` | `rrhh_expediente` | Es el destino del pago; el archivo bancario del Incremento 5 lo necesita, y ese es un proceso de nivel `canPayroll`. |
| `salario_anterior`, `salario_nuevo` | `rrhh_movimientos` | Un aumento revela los dos salarios. |
| `salario_min`, `salario_max` | `rrhh_puestos` | La banda salarial del puesto. **Se agrega en este incremento**, que fue la razón de dejarla fuera del Incremento 0. |

**Lo que NO es compensación**, aunque sea sensible: identidad, RTN, número de IHSS y RAP, fecha de nacimiento, dirección, contacto de emergencia, dependientes. Son datos personales y los protege el **alcance** (un colaborador ve los suyos, una jefatura los de su equipo, RRHH todos), no `canSeeCompensation`. Confundir las dos cosas haría que una jefatura no pudiera ver el teléfono de emergencia de alguien de su equipo, que es justo cuando lo necesita.

---

### Task 1: El cortafuegos de compensación

Va primero porque es la pieza de la que dependen todas las demás, y porque es lógica pura: se puede escribir y probar entera sin base de datos.

**Files:**
- Create: `lib/rrhh/compensacion.ts`, `lib/rrhh/compensacion.test.ts`
- Modify: `lib/rrhh/types.ts`

**Interfaces:**
- Produces: `COLUMNAS_COMPENSACION` (la lista cerrada), `COLUMNAS_EXPEDIENTE_BASE`, `COLUMNAS_EXPEDIENTE_COMPLETO`, `COLUMNAS_CONTRATO_BASE`, `COLUMNAS_CONTRATO_COMPLETO`, `columnasSegunPermiso()`, y el tipo `ConCompensacion<T>`.
- Consumes: `Perms` de `./permissions`.

- [ ] **Step 1: Escribir los tests que fallan**

```ts
// lib/rrhh/compensacion.test.ts
import { describe, it, expect } from 'vitest'
import {
  COLUMNAS_COMPENSACION, COLUMNAS_CONTRATO_BASE, COLUMNAS_CONTRATO_COMPLETO,
  COLUMNAS_EXPEDIENTE_BASE, COLUMNAS_EXPEDIENTE_COMPLETO, columnasSegunPermiso,
} from './compensacion'

/**
 * Es el test más importante del incremento. Si una columna de compensación se cuela en una lista
 * "base", el salario viaja al cliente de alguien que no tiene permiso para verlo — y no habría
 * ningún error: la interfaz simplemente no lo mostraría, y el dato estaría en el payload.
 */
describe('el cortafuegos de compensación', () => {
  const partir = (s: string) => s.split(',').map(c => c.trim()).filter(Boolean)

  it('ninguna lista base contiene una columna de compensación', () => {
    for (const lista of [COLUMNAS_EXPEDIENTE_BASE, COLUMNAS_CONTRATO_BASE]) {
      for (const columna of partir(lista)) {
        expect(COLUMNAS_COMPENSACION, `"${columna}" está en una lista base`)
          .not.toContain(columna)
      }
    }
  })

  it('las listas completas son la base más exactamente las de compensación', () => {
    const extra = partir(COLUMNAS_EXPEDIENTE_COMPLETO)
      .filter(c => !partir(COLUMNAS_EXPEDIENTE_BASE).includes(c))
    for (const c of extra) expect(COLUMNAS_COMPENSACION).toContain(c)
  })

  it('sin el permiso devuelve la lista base', () => {
    expect(columnasSegunPermiso(false, 'expediente')).toBe(COLUMNAS_EXPEDIENTE_BASE)
    expect(columnasSegunPermiso(false, 'contrato')).toBe(COLUMNAS_CONTRATO_BASE)
  })

  it('con el permiso devuelve la lista completa', () => {
    expect(columnasSegunPermiso(true, 'expediente')).toBe(COLUMNAS_EXPEDIENTE_COMPLETO)
  })

  // El default seguro: cualquier valor que no sea exactamente `true` cae en la lista base.
  it('un permiso indefinido se trata como ausente', () => {
    expect(columnasSegunPermiso(undefined as unknown as boolean, 'expediente'))
      .toBe(COLUMNAS_EXPEDIENTE_BASE)
  })
})
```

- [ ] **Step 2: Correr y verificar que falla** — `npx vitest run lib/rrhh/compensacion.test.ts` → FAIL, no existe el módulo.

- [ ] **Step 3: `lib/rrhh/compensacion.ts`**

`COLUMNAS_COMPENSACION` es la lista cerrada de la tabla de arriba. `columnasSegunPermiso(puedeVer, tabla)` devuelve la lista base o la completa. Nada más: es deliberadamente aburrido, porque es el punto único que hay que auditar.

- [ ] **Step 4: La unión discriminada en `types.ts`**

Es lo que hace que el compilador imponga el cortafuegos en la interfaz, no solo en la consulta:

```ts
/**
 * Un expediente tal como lo devuelve la consulta. La interfaz NO puede leer `salario_base` sin
 * comprobar antes `compensacion === true`: lo exige el compilador. Es la misma idea que la marca
 * del Alcance — convertir una regla que se recuerda en un error que no compila.
 */
export type ExpedienteVisible =
  | ({ compensacion: false } & ExpedienteBase)
  | ({ compensacion: true } & ExpedienteBase & CamposCompensacion)
```

- [ ] **Step 5: Verificar** — `npm test && npx tsc --noEmit`. Expected: tests nuevos en verde, total ≥ 187.

- [ ] **Step 6: Probar que la unión discriminada realmente bloquea**

Igual que se hizo con la marca del `Alcance`: escribir un archivo de prueba temporal que intente leer `expediente.salario_base` sin comprobar el discriminante, confirmar que `tsc` lo rechaza, y borrarlo. **Una guarda que no dispara es peor que ninguna guarda.**

- [ ] **Step 7: Commit** — `feat(rrhh): cortafuegos de compensacion por listas de columnas`

---

### Task 2: Migración del expediente, contratos y movimientos

**Files:**
- Create: `supabase/migrations/20260822000000_rrhh_expediente.sql`

**Interfaces:**
- Produces: `rrhh_expediente` (1:1), `rrhh_contratos` (1:N), `rrhh_movimientos` (1:N), y `salario_min`/`salario_max` en `rrhh_puestos`.

- [ ] **Step 1: `rrhh_expediente` — 1:1 con employees**

`employee_id uuid primary key references employees(id) on delete cascade`. La clave primaria **es** la foránea: eso impone el 1:1 sin necesidad de un unique aparte, y el `cascade` es correcto porque un expediente sin colaborador no significa nada.

Contenido: `identidad` (unique, nullable), `rtn`, `num_ihss`, `num_rap`, `fecha_nacimiento`, `genero`, `estado_civil`, `direccion`, `telefono_personal`, `contacto_emergencia_nombre`, `contacto_emergencia_telefono`, `contacto_emergencia_parentesco`, `banco`, `cuenta_bancaria`.

`identidad` va **unique pero nullable**: no se puede inventar la de los 44 que ya existen, y a la vez dos personas no pueden compartirla. En Postgres varios NULL no colisionan en un unique, así que las dos cosas se cumplen a la vez.

- [ ] **Step 2: `rrhh_contratos` — el historial salarial sale gratis**

Una fila por contrato, no una columna en `employees`: `tipo`, `salario_base numeric(14,2)`, `moneda text default 'HNL'`, `jornada`, `fecha_inicio`, `fecha_fin`, `vigente boolean`.

**Un solo contrato vigente por colaborador**, impuesto por la base y no por la aplicación:
```sql
create unique index if not exists rrhh_contratos_uno_vigente
  on rrhh_contratos (employee_id) where vigente;
```
Un índice unique parcial es la forma correcta: permite N contratos históricos y exactamente uno vigente. Sin él, un aumento mal aplicado dejaría dos vigentes y la planilla del Incremento 5 elegiría uno al azar.

- [ ] **Step 3: `rrhh_movimientos` — la bitácora del expediente**

`tipo` (`ascenso`, `aumento`, `traslado`, `cambio_jefatura`, `cambio_contrato`), `fecha`, `motivo`, `registrado_por_email`, y los pares `valor_anterior`/`valor_nuevo` como texto más `salario_anterior`/`salario_nuevo numeric` aparte.

Los salarios van en columnas propias y **no** dentro de un `jsonb` genérico: si estuvieran en un blob, el cortafuegos de columnas no podría excluirlos — o se devuelve el blob entero o nada.

- [ ] **Step 4: La banda salarial de `rrhh_puestos`**

`salario_min`, `salario_max numeric(14,2)`. Es lo que se dejó fuera del Incremento 0 a propósito: entra ahora, junto con el permiso que la protege.

- [ ] **Step 5: RLS, grants e índices**

Las tres tablas con `enable row level security` y **cero políticas**, `grant all ... to service_role`, y trigger `set_updated_at`. Índices por `employee_id` en las dos 1:N, y por `fecha_fin`/`vigente` donde el tablero los va a filtrar.

- [ ] **Step 6: Probar la migración contra un Postgres real**

Como en el Incremento 0: levantar un Postgres desechable, aplicar las migraciones del repo más las del Incremento 0 y esta, y verificar con SQL de verdad —no razonando— que:
1. Es idempotente (tres corridas).
2. El índice de "un solo vigente" **rechaza** un segundo contrato vigente para el mismo colaborador, y **acepta** varios no vigentes.
3. `identidad` acepta múltiples NULL y rechaza el duplicado.
4. El `cascade` del expediente funciona: borrar un empleado se lleva su expediente.
5. `deleteEmployee` de IT Manager sigue funcionando con las tablas nuevas colgando.
6. Un `select('*')` sobre `employees` **no** devuelve ninguna columna nueva de compensación.

- [ ] **Step 7: Commit**

---

### Task 3: Consultas y acciones del expediente

**Files:**
- Create: `lib/rrhh/expediente.ts`, `lib/rrhh/expediente-actions.ts`, `lib/rrhh/expediente.test.ts`
- Modify: `lib/rrhh/types.ts`

- [ ] **Step 1: Las firmas, que son el diseño**

Toda función recibe `Alcance` **y** el permiso de compensación. Dos parámetros obligatorios, dos preguntas distintas: el alcance dice **de quién** son las filas, el permiso dice **qué columnas** trae cada fila.

```ts
export async function getExpediente(
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
): Promise<ExpedienteVisible | null>
```

- [ ] **Step 2: Un test que demuestre que el cortafuegos no se puede saltar**

Con un doble de prueba del builder de PostgREST (el mismo `FiltrablePorId` estructural que ya usa `aplicarAlcance`), verificar que `getExpediente` con `puedeVerCompensacion = false` **pide** la lista base. Es testeable sin base porque el módulo elige la lista antes de la consulta.

- [ ] **Step 3: Registrar el movimiento es parte de guardar el contrato**

Cambiar el salario o el puesto no es un `update`: es un `update` **más** una fila en `rrhh_movimientos`. Va en la misma server action, no en dos, para que no exista un camino que cambie el salario sin dejar rastro. Es el mismo criterio que `logActivity` en `lib/it-manager/actions.ts`.

- [ ] **Step 4: Cerrar el contrato anterior al abrir el nuevo**

`vigente = false` y `fecha_fin` en el anterior, `vigente = true` en el nuevo, y el movimiento con los dos salarios. El índice unique parcial de la Task 2 castiga cualquier orden equivocado con un error, que es lo que se quiere.

- [ ] **Step 5: Las acciones de compensación exigen los dos permisos**

Escribir un salario exige `canEdit` **y** `canSeeCompensation`. Un analista sin el segundo puede corregir una dirección y no puede tocar un sueldo.

- [ ] **Step 6: Verificar y commit**

---

### Task 4: La ficha 360 — donde se ve la conexión con IT Manager

Es la pantalla que hace visible la tesis del spec: el mismo registro, dos portales.

**Files:**
- Create: `app/portales/rrhh/colaboradores/page.tsx`, `app/portales/rrhh/colaboradores/[id]/page.tsx`, `components/rrhh/ficha-view.tsx`, `components/rrhh/colaboradores-view.tsx`
- Create: `lib/rrhh/ficha.ts`

- [ ] **Step 1: `lib/rrhh/ficha.ts` — leer de IT sin tocar su código**

Consulta los equipos y licencias asignados a un colaborador desde `assets` y `license_assignments`. **Solo lectura**, con columnas enumeradas. Es la única parte del módulo que lee tablas de IT Manager, y por eso vive en su propio archivo: para que sea evidente dónde está la frontera.

- [ ] **Step 2: La pantalla**

Pestañas: Expediente · Contrato e historial · Documentos · Equipos y licencias · Trayectoria.

La pestaña de contrato **no se renderiza** si `canSeeCompensation` es falso — y no es solo una decisión visual: el dato no llegó al servidor de render, porque la consulta pidió la lista base. La unión discriminada hace que el compilador lo confirme.

- [ ] **Step 3: El costo total del colaborador**

Salario anual más licencias asignadas más equipo amortizado. Es lo que Marcelo pidió en el demo (§12.7 del spec) y lo que ningún sistema de MPL puede hacer hoy: IT tiene el costo de licencias y equipos, RRHH tiene el salario. Va detrás de `canSeeCompensation`.

- [ ] **Step 4: Verificar y commit**

---

### Task 5: Documentos con vencimiento

**Files:**
- Create: `supabase/migrations/20260822000001_rrhh_documentos.sql`, `lib/rrhh/documentos.ts`, `lib/rrhh/documentos-server.ts`, `lib/rrhh/documentos.test.ts`, `components/rrhh/documentos-drop.tsx`

Se copia el patrón de `reclamo_adjuntos`, que ya está probado en producción, incluidas sus **dos defensas**:

- [ ] **Step 1: El bucket y la tabla** — bucket `rrhh-documentos` privado, tabla con `storage_path` unique, `tipo`, `fecha_emision`, `fecha_vencimiento`.

- [ ] **Step 2: Validación pura** — tipos permitidos, tamaño máximo, y `rutaDocumento(employeeId, nombre, uuid)` con el uuid como parámetro para que la función sea pura y testeable. Copia de `lib/reclamos/adjuntos.ts`.

- [ ] **Step 3: Las dos defensas del precedente**
1. `verificarObjetoSubido` — consultar el objeto **real** en el bucket y comparar tamaño y tipo, no confiar en lo que reportó el navegador.
2. `perteneceAlColaborador(path, employeeId)` — sin esta comprobación, un cliente manipulado podría registrar bajo un colaborador el documento de **otro**, y el borrado se llevaría el archivo ajeno. Es exactamente el agujero que `perteneceAlReclamo` cierra en reclamos.

- [ ] **Step 4: El tablero de vencimientos**

Documentos vencidos y por vencer en 30/60/90 días, con el alcance aplicado. Es lo que un Excel no hace y la razón por la que `fecha_vencimiento` no es decorativa.

- [ ] **Step 5: Verificar y commit**

---

### Task 6: Dependientes, educación e historial laboral

Las tres tablas 1:N livianas del expediente. Ninguna es compensación: las protege el alcance.

**Files:**
- Create: `supabase/migrations/20260822000002_rrhh_expediente_detalle.sql`, `lib/rrhh/detalle.ts`, `lib/rrhh/detalle-actions.ts`

- [ ] **Step 1: `rrhh_dependientes`** — `nombre`, `parentesco`, `fecha_nacimiento`, `es_beneficiario`. El demo mostró que se usan para el IHSS y para los seguros; `es_beneficiario` los distingue de los dependientes que solo son dependientes.
- [ ] **Step 2: `rrhh_educacion`** — `nivel`, `titulo`, `institucion`, `anio`, `documento_id` opcional al documento adjunto.
- [ ] **Step 3: `rrhh_historial_laboral`** — `empresa`, `puesto`, `desde`, `hasta`, `motivo_salida`.
- [ ] **Step 4: Verificar y commit**

---

### Task 7: Organigrama y antigüedad

**Files:**
- Create: `app/portales/rrhh/organigrama/page.tsx`, `components/rrhh/organigrama-view.tsx`, `lib/rrhh/organigrama.ts`, `lib/rrhh/organigrama.test.ts`

- [ ] **Step 1: Construir el árbol es lógica pura**

`construirArbol(aristas)` a partir de `jefe_id`, con las mismas dos garantías que `cadenaDeMando`: **iterativo** y **a prueba de ciclos**. Hoy `jefe_id` está en NULL para todo el padrón, así que el primer caso de prueba que importa es el degenerado: sin jerarquía, el árbol es una lista plana y la pantalla tiene que decirlo, no mostrarse vacía.

- [ ] **Step 2: Asignar la jefatura desde la pantalla**

Es lo que hace que el organigrama exista como dato. Con dos validaciones: no puede ser su propio jefe (el CHECK de la base ya lo impide, pero el mensaje tiene que ser legible) y **no puede crear un ciclo** — eso la base no lo impide y hay que comprobarlo en la aplicación, con un test.

- [ ] **Step 3: Reporte de antigüedad** — años y meses desde `start_date`, con los días de vacaciones que le corresponderían según la escala del Código del Trabajo. Es un cálculo puro y es el puente natural al Incremento 2.

- [ ] **Step 4: Verificar y commit**

---

### Task 8: Verificación y cierre

- [ ] **Step 1: La tríada completa** — `npm test && npx tsc --noEmit && npm run build`.

- [ ] **Step 2: Auditoría del cortafuegos, a mano y en el código**

`grep -rn "salario\|cuenta_bancaria" lib/rrhh/ components/rrhh/` y revisar **cada** aparición: ninguna puede estar en un camino que no haya comprobado `canSeeCompensation`. Es el equivalente a leer el propio diff en modo adversarial.

- [ ] **Step 3: Probar las migraciones contra un Postgres real**, como en la Task 2 y como se hizo en el Incremento 0. Incluir la comprobación de que `select('*')` sobre `employees` sigue sin devolver compensación.

- [ ] **Step 4: Recorrido de no-regresión de IT Manager** — el mismo de `PENDIENTES.md`. Este incremento no toca su código, pero le cuelga tablas nuevas por FK.

- [ ] **Step 5: Actualizar `PENDIENTES.md`** con las tres migraciones nuevas y su orden.

---

## Decisiones tomadas en este plan

| Decisión | Elección | Motivo |
|---|---|---|
| Cómo se protege la compensación | Listas de columnas distintas en el `select`, no ocultar en la interfaz | Lo que no se pide, no viaja. Ocultar en la interfaz deja el salario en el payload de quien abra las herramientas del navegador. |
| Cómo se impone en el código | Unión discriminada por `compensacion: boolean` | El compilador rechaza leer un salario sin comprobar el permiso. Misma filosofía que la marca del `Alcance`. |
| Salario: columna o tabla | Tabla `rrhh_contratos`, una fila por contrato | El historial salarial sale gratis y la liquidación del Incremento 5 lo necesita. Un `update` sobre una columna borraría el pasado. |
| Un solo contrato vigente | Índice unique parcial `where vigente` | Lo impone la base, no la aplicación. Dos vigentes harían que la planilla eligiera uno al azar. |
| Movimientos: `jsonb` o columnas | Columnas, con los salarios aparte | Dentro de un blob, el cortafuegos no podría excluir el salario: sería todo o nada. |
| Identidad | Unique **y** nullable | No se puede inventar la de los 44 existentes, y dos personas no pueden compartirla. En Postgres varios NULL no colisionan. |
| Qué es compensación | Salario, banda salarial, banco y cuenta | La identidad y el IHSS son datos personales: los protege el **alcance**. Meterlos en `canSeeCompensation` impediría que una jefatura vea el contacto de emergencia de su equipo, que es justo cuando se necesita. |

## Preguntas abiertas

1. **La cuenta bancaria, ¿se guarda cifrada?** La propuesta es guardarla en claro en una tabla que solo alcanza la service role key, igual que todo lo demás del repo. Cifrarla con `pgcrypto` es posible, pero la clave tendría que vivir en algún lado y hoy no hay dónde: sería seguridad aparente. **Recomendación:** en claro ahora, y anotarlo como endurecimiento para cuando exista una gestión de claves.
2. **Retención del expediente** (§11.7 del spec, sigue abierta). ¿Cuánto se conserva el de alguien que ya salió, y quién puede consultarlo? Afecta este incremento porque es donde se empiezan a guardar los datos.
3. **¿El colaborador ve su propio salario en este incremento?** Por la matriz de permisos, sí: `canSeeCompensation` × alcance `propio`. Confirmar que se quiere eso ya, o si la pestaña de contrato se le oculta hasta que exista el comprobante de pago del Incremento 5.
4. **¿Quién carga los 44 expedientes?** El Excel de RRHH es la fuente, pero nadie lo ha visto todavía. Si tiene los datos, vale una carga masiva; si no, es captura a mano y conviene priorizar qué campos.

---

## Estado de la implementación (2026-08-21)

Las siete tareas están implementadas en la rama `claude/hr-module-brainstorm-7kw9dg`, y **las
tres migraciones ya están aplicadas en la Supabase de la nube** (las corrió el usuario).

**Verificación.** De 182 tests al cerrar el Incremento 0 a **273 en 22 archivos**;
`npx tsc --noEmit` exit 0; `npm run build` exit 0 con las cuatro rutas de RRHH compilando. Los 3
errores de `supabaseUrl is required` del build son preexistentes.

### El cortafuegos, auditado al cierre

- Los **cuatro** tipos (`ContratoVisible`, `ExpedienteVisible`, `MovimientoVisible`,
  `PuestoVisible`) rechazan leer un campo de compensación sin comprobar el discriminante:
  verificado con un archivo de prueba que intenta las cuatro lecturas y produce cuatro `TS2339`.
- **Ninguna consulta de `lib/rrhh/` usa `select('*')`.** Las únicas coincidencias del grep son
  comentarios que explican por qué.
- Las tres guardas de `compensacion.ts` se verificaron rompiéndolas a propósito: la unión
  discriminada, la cobertura de la tupla y el `satisfies keyof`.
- Dos tests estructurales cubren lo que el compilador no ve: que toda acción que escriba
  compensación pida `compensacion: true`, y que las dos defensas de documentos estén en el orden
  correcto. Ambos verificados rompiéndolos.

### Lo que la implementación encontró y el plan no anticipaba

Cinco cosas, todas descubiertas por un test o por el compilador.

| Hallazgo | Cómo apareció |
|---|---|
| **`rutaDocumento` no saneaba la "extensión".** `'../../etc/passwd'.lastIndexOf('.')` da 4, así que `./etc/passwd` pasaba sin sanear y producía un path con barras de más. **La misma lógica está en `lib/reclamos/adjuntos.ts:rutaAdjunto`, en producción** — no explotable porque `formaValidaDePath` rechaza el registro, pero mal. Fuera de alcance; anotado para reportar. | Un test de saneado de rutas |
| **La antigüedad daba días negativos.** El "préstamo" de días no alcanza cuando el día de ingreso excede los del mes prestado (31 de enero a 1 de marzo). Reescrita con aritmética de calendario y recorte al último día del mes. | Un test de corte de mes |
| **`TS2589` en un select anidado.** La inferencia de `supabase-js` parsea la cadena del `select` y revienta. Confirmó la segunda razón de ser de `ClienteRrhh`, que se extrajo a `lib/rrhh/cliente.ts`. | El compilador |
| **`getPuestos` omitía la banda salarial por accidente**, con una lista de columnas fija de cuando la banda no existía. | Conectar el cortafuegos |
| **Dos errores de nulabilidad en mis propios tests** pasaron vitest y los atrapó `tsc`. | El compilador, dos veces |

### Desviaciones respecto de este plan

| Desviación | Por qué |
|---|---|
| `lib/rrhh/costo.ts` y `lib/rrhh/organigrama.ts` no estaban en el plan como archivos propios. | Salieron de separar la lógica pura de la que toca la base, que es el patrón del repo (`adjuntos.ts` / `adjuntos-server.ts`). Es lo que hace testeable el cálculo del costo y el árbol. |
| La Task 6 quedó de última, no antes de organigrama. | El organigrama es el puente al Incremento 2 y la Task 6 es la más simple: dejarla al final no bloqueaba nada. |
| El aniversario del 29 de febrero se resuelve como el 28. | Es una convención que el código no puede deducir. Es la habitual y la más favorable al colaborador. Queda documentada en el código y en su test. |

### Preguntas abiertas que siguen abiertas

1. **La cuenta bancaria no se cifra.** Va en claro en una tabla que solo alcanza la service role
   key. Cifrarla exige una gestión de claves que hoy no existe, y hacerlo sin eso sería seguridad
   aparente. Queda como endurecimiento.
2. **Retención del expediente** (§11.7 del spec). Sin resolver, y ahora sí urge: la base ya guarda
   identidad, salud y salarios.
3. **`abrirContrato` no es atómico.** Son tres escrituras y `supabase-js` no hace transacciones
   multi-sentencia. Hay compensación si falla el alta, pero la versión atómica necesita una función
   de Postgres — y el repo no tiene ni un `.rpc()`.
4. **Quién carga los 44 expedientes.** El Excel de RRHH sigue sin verse.
