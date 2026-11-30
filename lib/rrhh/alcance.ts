// El Alcance: qué FILAS puede ver quien ya tiene permiso de entrar.
//
// ── `alcanzaA` NO es un filtro de empresa. Leer esto antes de usarlo ──
//
// Con alcance `'todos'` —el de `admin_rrhh`, `analista_rrhh` y `auditor`— `alcanzaA` devuelve
// TRUE PARA CUALQUIER ID DEL GRUPO. Es correcto: el alcance recorta de qué PERSONAS son las
// filas, y «todos» quiere decir todos. De qué EMPRESAS son las filas lo recorta el ÁMBITO
// (lib/empresas/ambito.ts), que es otro filtro y vive en otro lado.
//
// La consecuencia práctica, que es la que hay que tener presente: una lectura POR UN ID QUE VIENE
// DE LA PETICIÓN, comprobada solo con `alcanzaA`, deja ver la fila de alguien de otra empresa del
// grupo a quien conozca el UUID. Necesita ADEMÁS una lectura con ámbito —`empresaDelColaborador(
// clienteConAmbito(ambito), employeeId)` es el helper que ya usan solicitudes, incapacidades,
// trámites y los permisos guiados—.
//
// Esto no es teórico: es exactamente el hallazgo H2. `/portales/rrhh/contratos/<uuid>/imprimir`
// comprobaba permiso de compensación y alcance, y nada más; alguien de una empresa del grupo veía
// el contrato de otra, con el sueldo adentro. Este párrafo es el comentario que le habría ahorrado
// ese error a quien escribió esa ruta.
//
// El censo de dónde sigue pasando está en lib/rrhh/alcance-sin-ambito.ts, con su guardián.
//
// Módulo PURO a propósito. lib/rrhh/guard.ts hace el IO (NextAuth + Supabase) y no se puede
// testear en este repo (vitest corre en node, sin jsdom y sin mocks de Supabase). Todo lo que
// decide el alcance —el mapeo rol→tipo, la caminata de la cadena de mando y la aplicación del
// filtro a la consulta— vive aquí, y por eso sí tiene tests.

import type { AristaMando } from './types'
import type { RrhhRole } from './permissions'

// ── La marca ────────────────────────────────────────────────────────────────────
// `Alcance` lleva un campo fantasma que solo este módulo puede producir. Sin él, el tipo sería
// estructural y cualquiera podría escribir `getColaboradores({ tipo: 'todos' })` a mano: la firma
// obligatoria seguiría compilando y el alcance dejaría de proteger nada. Con la marca, el único
// camino para obtener un Alcance son las constructoras de abajo, y las llama el guard.
// La marca no existe en runtime: es un `declare const`, no una propiedad real del objeto.
declare const MARCA_ALCANCE: unique symbol
interface Marca {
  readonly [MARCA_ALCANCE]: 'lib/rrhh/alcance'
}

/** Tipos de alcance. Mismo discriminante y mismos campos que el spec §6, más la marca. */
export type Alcance =
  | ({ tipo: 'todos' } & Marca)
  | ({ tipo: 'equipo'; employeeIds: string[] } & Marca)
  | ({ tipo: 'propio'; employeeId: string } & Marca)

export type TipoAlcance = Alcance['tipo']

const marcar = <T extends { tipo: TipoAlcance }>(a: T): T & Marca => a as T & Marca

/** Toda la empresa. Solo para admin_rrhh, analista_rrhh y auditor. */
export function alcanceTodos(): Alcance {
  return marcar({ tipo: 'todos' as const })
}

/**
 * La cadena de mando de una jefatura, ella incluida.
 * Lanza si la lista viene vacía: un `in('id', [])` produciría una consulta que en el mejor caso
 * devuelve cero filas y en el peor se malinterpreta como "sin filtro". Una jefatura siempre se
 * ve a sí misma, así que la lista vacía solo puede ser un bug del resolvedor.
 */
export function alcanceEquipo(employeeIds: string[]): Alcance {
  const ids = [...new Set(employeeIds.filter(Boolean))]
  if (ids.length === 0) throw new Error('Alcance de equipo vacío: la jefatura debe incluirse a sí misma')
  return marcar({ tipo: 'equipo' as const, employeeIds: ids })
}

/** Una sola persona. El colaborador en autoservicio. */
export function alcancePropio(employeeId: string): Alcance {
  const id = employeeId.trim()
  if (!id) throw new Error('Alcance propio sin employee_id')
  return marcar({ tipo: 'propio' as const, employeeId: id })
}

// ── Rol → tipo de alcance ───────────────────────────────────────────────────────

/**
 * El tipo de alcance es una propiedad del ROL, no del permiso. Tabla del spec §6.
 * Un rol no puede acumular alcances: `user_portal_access` tiene UNIQUE(user_id, portal_id),
 * o sea un solo rol por usuario por portal, garantizado por constraint.
 */
export function tipoAlcanceDeRol(role: RrhhRole): TipoAlcance {
  switch (role) {
    case 'admin_rrhh':
    case 'analista_rrhh':
    case 'auditor':
      return 'todos'
    case 'jefatura':
      return 'equipo'
    case 'colaborador':
      return 'propio'
  }
}

/** True si el rol necesita estar vinculado a una fila de employees para poder resolver su alcance. */
export function requiereVinculoEmpleado(role: RrhhRole): boolean {
  return tipoAlcanceDeRol(role) !== 'todos'
}

// ── Cadena de mando ─────────────────────────────────────────────────────────────

/**
 * Descendencia de `raizId` en el organigrama (`employees.jefe_id`), la raíz incluida.
 *
 * Caminata iterativa con conjunto de visitados: es a prueba de ciclos por construcción. Si los
 * datos dicen que A es jefe de B y B es jefe de A, cada id se agrega una sola vez y la caminata
 * termina; nunca hay recursión ni bucle infinito. Un auto-ciclo (jefe_id = id propio) tampoco
 * repite. Los ciclos son datos corruptos, no un caso de uso — pero un permiso no se puede colgar
 * esperando que los datos estén bien.
 *
 * Equivalente en SQL (documentado por si el padrón crece y hay que bajarlo a la base):
 *
 *   with recursive descendencia as (
 *     select e.id, array[e.id] as ruta from employees e where e.id = p_raiz
 *     union all
 *     select h.id, d.ruta || h.id
 *       from employees h join descendencia d on h.jefe_id = d.id
 *      where not h.id = any(d.ruta)          -- corta el ciclo A→B→A
 *   )
 *   select id from descendencia;
 *
 * Se prefirió la caminata en TypeScript por tres razones: (1) el padrón son ~60 filas de dos
 * columnas, unos pocos KB; (2) las migraciones se aplican a mano y sin CI, así que una función de
 * Postgres ausente devolvería `data ?? []` — una jefatura viendo un equipo vacío, sin error; (3)
 * así el caso del ciclo es un test unitario y no una verificación manual en el SQL Editor.
 * (La razón 2 decía además «el repo no tiene ni un `.rpc()`», y eso es falso: hay ~19 llamadas en
 * `lib/`. No cambia la decisión —el riesgo es que la función FALTE, no que no se sepa llamarla—
 * pero sí la vuelve una elección y no una imposibilidad.) `getAristasMando()` en el guard pone el tope de filas
 * que hace que este razonamiento siga siendo cierto.
 */
export function cadenaDeMando(aristas: readonly AristaMando[], raizId: string): string[] {
  const hijosPorJefe = new Map<string, string[]>()
  for (const a of aristas) {
    if (!a.jefe_id || a.jefe_id === a.id) continue // auto-ciclo: no es una arista
    const hijos = hijosPorJefe.get(a.jefe_id)
    if (hijos) hijos.push(a.id)
    else hijosPorJefe.set(a.jefe_id, [a.id])
  }

  const visitados = new Set<string>([raizId])
  const pendientes = [raizId]
  const resultado = [raizId]

  while (pendientes.length > 0) {
    const actual = pendientes.pop() as string
    for (const hijo of hijosPorJefe.get(actual) ?? []) {
      if (visitados.has(hijo)) continue // aquí muere el ciclo
      visitados.add(hijo)
      resultado.push(hijo)
      pendientes.push(hijo)
    }
  }

  return resultado
}

// ── Aplicar el alcance a una consulta ───────────────────────────────────────────

/**
 * Lo mínimo que necesitamos de un builder de PostgREST. Se declara estructuralmente en vez de
 * importar PostgrestFilterBuilder para dos cosas: que este módulo siga siendo puro (y por tanto
 * testeable con un doble de prueba) y que no dependa de los tipos internos de supabase-js.
 */
export interface FiltrablePorId<Q> {
  eq(columna: string, valor: string): Q
  in(columna: string, valores: string[]): Q
}

/**
 * Traduce el Alcance a filtros de la consulta. Es el ÚNICO lugar del módulo donde se decide qué
 * filas se devuelven, así que es el único lugar que hay que auditar.
 *
 * `columna` es el nombre de la columna que apunta al empleado: 'id' en employees, 'employee_id'
 * en las tablas satélite del expediente.
 */
export function aplicarAlcance<Q extends FiltrablePorId<Q>>(
  consulta: Q,
  alcance: Alcance,
  columna = 'id',
): Q {
  switch (alcance.tipo) {
    case 'todos':
      return consulta
    case 'equipo':
      return consulta.in(columna, alcance.employeeIds)
    case 'propio':
      return consulta.eq(columna, alcance.employeeId)
  }
}

/**
 * ¿El alcance alcanza a este empleado? Para validar en memoria lo que ya se leyó
 * (p. ej. el `employee_id` de una fila que llegó por otro camino) antes de mostrarlo.
 */
export function alcanzaA(alcance: Alcance, employeeId: string): boolean {
  switch (alcance.tipo) {
    case 'todos':
      return true
    case 'equipo':
      return alcance.employeeIds.includes(employeeId)
    case 'propio':
      return alcance.employeeId === employeeId
  }
}

/** Descripción del alcance para la franja de rol y la bitácora. */
export function describirAlcance(alcance: Alcance): string {
  switch (alcance.tipo) {
    case 'todos':
      return 'Toda la empresa'
    case 'equipo':
      return `Su equipo (${alcance.employeeIds.length} ${alcance.employeeIds.length === 1 ? 'persona' : 'personas'})`
    case 'propio':
      return 'Solo su expediente'
  }
}

// ── El vínculo portal_users.email → employees.email ─────────────────────────────

/**
 * Normaliza un correo para cruzar `portal_users.email` con `employees.email`.
 *
 * Son dos tablas distintas sin ninguna FK entre ellas: el correo es la única llave disponible.
 * `getPortalUserByEmail` ya busca con `email.toLowerCase()`, así que el mismo criterio se aplica
 * del lado de employees. La migración del Incremento 0 debe dejar el invariante verificado:
 *   select id, email from employees where email <> lower(btrim(email));   -- debe dar 0 filas
 */
export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase()
}
