import type { ConCompensacion, Contrato, Expediente, Movimiento, PuestoCompleto } from './types'

/**
 * El cortafuegos de compensación.
 *
 * ── El problema que resuelve ──
 * A partir del Incremento 1 la base contiene salarios y cuentas bancarias, y no todo el mundo
 * puede verlos: `canSeeCompensation` los separa de `canEdit` justamente para que una jefatura
 * pueda aprobar las vacaciones de su equipo sin ver un solo sueldo.
 *
 * ── Por qué se protege eligiendo columnas y no ocultando en la interfaz ──
 * Ocultar en la interfaz deja el salario en el payload que llega al navegador: cualquiera que
 * abra las herramientas de desarrollo lo lee. Aquí el dato NUNCA SE PIDE. Lo que no se pide, no
 * viaja. Es una diferencia de una línea de código y de una categoría de riesgo.
 *
 * ── Cómo se evita que la lista y el tipo se separen ──
 * El riesgo de un cortafuegos por listas es la deriva: alguien agrega una columna sensible, la
 * declara en el tipo y se olvida de la lista. Aquí eso no puede pasar, porque las dos cosas
 * derivan de la MISMA tupla de campos:
 *
 *   1. `CAMPOS_<TABLA>` enumera la fila completa, y una guarda de tipos rompe la compilación si
 *      no cubre todas las claves de la interfaz.
 *   2. `CAMPOS_<TABLA>_COMPENSACION` es el subconjunto sensible, tipado contra `keyof` la
 *      interfaz: un nombre mal escrito no compila.
 *   3. La lista base se CALCULA restando la segunda de la primera. No se escribe a mano, así que
 *      no se puede escribir mal.
 *   4. Los tipos `Base` y `Compensacion` se derivan con `Omit` y `Pick` de las mismas tuplas.
 *
 * El único trabajo al agregar una columna sensible es ponerla en las dos tuplas. Olvidarla en la
 * de compensación la deja en la lista base, y eso lo atrapa `compensacion.test.ts`.
 */

// ── Expediente ──────────────────────────────────────────────────────────────────

const CAMPOS_EXPEDIENTE = [
  'employee_id', 'identidad', 'rtn', 'num_ihss', 'num_rap', 'fecha_nacimiento',
  'genero', 'estado_civil', 'direccion', 'telefono_personal',
  'contacto_emergencia_nombre', 'contacto_emergencia_telefono', 'contacto_emergencia_parentesco',
  'banco', 'cuenta_bancaria',
  'actualizado_por_email', 'created_at', 'updated_at',
] as const satisfies readonly (keyof Expediente)[]

const CAMPOS_EXPEDIENTE_COMPENSACION = [
  'banco', 'cuenta_bancaria',
] as const satisfies readonly (keyof Expediente)[]

// ── Contrato ────────────────────────────────────────────────────────────────────

const CAMPOS_CONTRATO = [
  'id', 'employee_id', 'tipo', 'jornada', 'salario_base', 'moneda',
  'fecha_inicio', 'fecha_fin', 'vigente', 'notas', 'created_at', 'updated_at',
] as const satisfies readonly (keyof Contrato)[]

const CAMPOS_CONTRATO_COMPENSACION = [
  'salario_base', 'moneda',
] as const satisfies readonly (keyof Contrato)[]

// ── Movimiento ──────────────────────────────────────────────────────────────────

const CAMPOS_MOVIMIENTO = [
  'id', 'employee_id', 'tipo', 'fecha', 'motivo', 'valor_anterior', 'valor_nuevo',
  'salario_anterior', 'salario_nuevo', 'registrado_por_email', 'created_at',
] as const satisfies readonly (keyof Movimiento)[]

const CAMPOS_MOVIMIENTO_COMPENSACION = [
  'salario_anterior', 'salario_nuevo',
] as const satisfies readonly (keyof Movimiento)[]

// ── Puesto ──────────────────────────────────────────────────────────────────────

const CAMPOS_PUESTO = [
  'id', 'empresa_id', 'departamento_id', 'nombre', 'descripcion', 'activo',
  'salario_min', 'salario_max', 'created_at', 'updated_at',
] as const satisfies readonly (keyof PuestoCompleto)[]

const CAMPOS_PUESTO_COMPENSACION = [
  'salario_min', 'salario_max',
] as const satisfies readonly (keyof PuestoCompleto)[]

// ── Guardas de compilación: las tuplas cubren la interfaz entera ────────────────
//
// Sin esto, olvidar una columna en la tupla la dejaría fuera de las DOS listas y el campo
// simplemente no llegaría nunca — un fallo silencioso en la otra dirección.

type Sobran<Claves, Tupla extends readonly unknown[]> = Exclude<Claves, Tupla[number]>
type Cubre<Claves, Tupla extends readonly unknown[]> =
  Sobran<Claves, Tupla> extends never ? true : never

const _CUBRE_EXPEDIENTE: Cubre<keyof Expediente, typeof CAMPOS_EXPEDIENTE> = true
const _CUBRE_CONTRATO: Cubre<keyof Contrato, typeof CAMPOS_CONTRATO> = true
const _CUBRE_MOVIMIENTO: Cubre<keyof Movimiento, typeof CAMPOS_MOVIMIENTO> = true
const _CUBRE_PUESTO: Cubre<keyof PuestoCompleto, typeof CAMPOS_PUESTO> = true
void _CUBRE_EXPEDIENTE
void _CUBRE_CONTRATO
void _CUBRE_MOVIMIENTO
void _CUBRE_PUESTO

// ── La lista cerrada de lo que es compensación ──────────────────────────────────

/**
 * Todos los nombres de columna que este archivo considera compensación, en todas las tablas.
 * Es lo que audita el test: ninguna lista base puede contener uno de estos.
 */
export const CAMPOS_COMPENSACION: readonly string[] = [
  ...CAMPOS_EXPEDIENTE_COMPENSACION,
  ...CAMPOS_CONTRATO_COMPENSACION,
  ...CAMPOS_MOVIMIENTO_COMPENSACION,
  ...CAMPOS_PUESTO_COMPENSACION,
].filter((c, i, todos) => todos.indexOf(c) === i)

// ── Las listas de columnas del `select` ─────────────────────────────────────────

/** Resta: la base es la tupla completa menos la de compensación. No se escribe a mano. */
function listaBase(
  todos: readonly string[],
  compensacion: readonly string[],
): string {
  return todos.filter(c => !compensacion.includes(c)).join(',')
}

export const COLUMNAS_EXPEDIENTE_BASE = listaBase(CAMPOS_EXPEDIENTE, CAMPOS_EXPEDIENTE_COMPENSACION)
export const COLUMNAS_EXPEDIENTE_COMPLETO = CAMPOS_EXPEDIENTE.join(',')

export const COLUMNAS_CONTRATO_BASE = listaBase(CAMPOS_CONTRATO, CAMPOS_CONTRATO_COMPENSACION)
export const COLUMNAS_CONTRATO_COMPLETO = CAMPOS_CONTRATO.join(',')

export const COLUMNAS_MOVIMIENTO_BASE = listaBase(CAMPOS_MOVIMIENTO, CAMPOS_MOVIMIENTO_COMPENSACION)
export const COLUMNAS_MOVIMIENTO_COMPLETO = CAMPOS_MOVIMIENTO.join(',')

export const COLUMNAS_PUESTO_BASE = listaBase(CAMPOS_PUESTO, CAMPOS_PUESTO_COMPENSACION)
export const COLUMNAS_PUESTO_COMPLETO = CAMPOS_PUESTO.join(',')

// ── Las funciones que eligen ────────────────────────────────────────────────────
//
// `puedeVer === true` y no `if (puedeVer)`: es fail-closed explícito. Un `undefined` que
// TypeScript no atrapó —por ejemplo una fila de portal_roles donde la columna todavía no
// existía— tiene que caer en la lista base, nunca en la completa.

export function columnasExpediente(puedeVer: boolean): string {
  return puedeVer === true ? COLUMNAS_EXPEDIENTE_COMPLETO : COLUMNAS_EXPEDIENTE_BASE
}

export function columnasContrato(puedeVer: boolean): string {
  return puedeVer === true ? COLUMNAS_CONTRATO_COMPLETO : COLUMNAS_CONTRATO_BASE
}

export function columnasMovimiento(puedeVer: boolean): string {
  return puedeVer === true ? COLUMNAS_MOVIMIENTO_COMPLETO : COLUMNAS_MOVIMIENTO_BASE
}

export function columnasPuesto(puedeVer: boolean): string {
  return puedeVer === true ? COLUMNAS_PUESTO_COMPLETO : COLUMNAS_PUESTO_BASE
}

// ── Los tipos que ve la interfaz ────────────────────────────────────────────────

export type ExpedienteBase = Omit<Expediente, (typeof CAMPOS_EXPEDIENTE_COMPENSACION)[number]>
export type ExpedienteCompensacion = Pick<Expediente, (typeof CAMPOS_EXPEDIENTE_COMPENSACION)[number]>

export type ContratoBase = Omit<Contrato, (typeof CAMPOS_CONTRATO_COMPENSACION)[number]>
export type ContratoCompensacion = Pick<Contrato, (typeof CAMPOS_CONTRATO_COMPENSACION)[number]>

export type MovimientoBase = Omit<Movimiento, (typeof CAMPOS_MOVIMIENTO_COMPENSACION)[number]>
export type MovimientoCompensacion = Pick<Movimiento, (typeof CAMPOS_MOVIMIENTO_COMPENSACION)[number]>

export type PuestoBase = Omit<PuestoCompleto, (typeof CAMPOS_PUESTO_COMPENSACION)[number]>
export type PuestoCompensacion = Pick<PuestoCompleto, (typeof CAMPOS_PUESTO_COMPENSACION)[number]>

// ── Las uniones discriminadas: el cortafuegos que impone el compilador ─────────
//
// Estas son las que devuelven las consultas. La interfaz no puede leer un salario sin comprobar
// antes `compensacion === true`, porque en la otra rama de la unión el campo NO EXISTE.
//
// Es la diferencia entre "acordate de comprobar el permiso" y "no compila si no lo comprobás".

export type ExpedienteVisible = ConCompensacion<ExpedienteBase, ExpedienteCompensacion>
export type ContratoVisible = ConCompensacion<ContratoBase, ContratoCompensacion>
export type MovimientoVisible = ConCompensacion<MovimientoBase, MovimientoCompensacion>
export type PuestoVisible = ConCompensacion<PuestoBase, PuestoCompensacion>

/**
 * Envuelve las filas que devolvió PostgREST en la unión discriminada.
 *
 * Es el único punto donde se construye el discriminante, y lo construye a partir del MISMO
 * booleano que eligió la lista de columnas. Así el tipo no puede mentir sobre el contenido: si
 * se pidió la lista base, el discriminante dice `false`, y la interfaz no tiene forma de leer un
 * campo que además no llegó.
 */
export function marcarCompensacion<Base, Comp>(
  filas: unknown[],
  puedeVer: boolean,
): ConCompensacion<Base, Comp>[] {
  const compensacion = puedeVer === true
  return filas.map(f => ({ ...(f as object), compensacion })) as ConCompensacion<Base, Comp>[]
}
