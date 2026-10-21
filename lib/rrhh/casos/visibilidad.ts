// Quién ve qué en un caso de RRHH (spec §4): la ÚNICA fuente de la regla que usa el guard.
//
// Módulo PURO: recibe los hechos ya leídos (caso, receptores de su empresa, organigrama) y
// decide. Sin I/O y sin console. La visibilidad es por caso, nunca por rol: un admin_rrhh,
// analista, jefatura, auditor o super admin sin relación con el caso obtiene 'ninguna'.

import type { AristaMando } from '../types'
import { UMBRAL_ANONIMO, type EstadoCaso } from './tipos'

export interface HechosCaso {
  id: string
  empresaId: string
  estado: EstadoCaso
  /** employee_id de quien reportó, solo si fue con nombre (null si anónimo). */
  reportadoPor: string | null
  /** employee_id de los involucrados de la lista (el nombre libre no se cruza). */
  involucrados: readonly string[]
  /** employee_id de los designados vigentes (sin quitado_dia). */
  designados: readonly string[]
  /** Correos con acción 'excusarse' en el rastro. */
  excusados: readonly string[]
}

export interface QuienMira {
  email: string
  /** Su ficha en el padrón; null si no tiene. */
  employeeId: string | null
  /** Fila explícita admin_rrhh en user_portal_access (el super admin derivado no cuenta). */
  adminRrhhExplicito: boolean
  empresas: readonly string[]
}

export type Relacion = 'reportante' | 'designado' | 'receptor' | 'gestor' | 'respaldo' | 'ninguna'

export type Capacidad =
  | 'ver_fila'
  | 'abrir_recepcion'
  | 'leer_completo'
  | 'designar'
  | 'escribir'
  | 'cambiar_estado'
  | 'ver_como_reportante'

/** Receptores y candidatos, ya filtrados a ficha activa en la empresa del caso. */
export interface Persona {
  employeeId: string
  email: string
}

export interface CandidatoDesignable extends Persona {
  nombre: string
}

const normalizarCorreo = (correo: string) => correo.trim().toLowerCase()

/** Toda la cadena de mando hacia arriba (sin la persona). Un ciclo corta la caminata. */
export function jefaturasDe(aristas: readonly AristaMando[], employeeId: string): string[] {
  const jefeDe = new Map<string, string | null>()
  for (const a of aristas) jefeDe.set(a.id, a.jefe_id)

  const visitados = new Set<string>([employeeId])
  const resultado: string[] = []
  let actual = jefeDe.get(employeeId) ?? null
  while (actual !== null && !visitados.has(actual)) {
    visitados.add(actual)
    resultado.push(actual)
    actual = jefeDe.get(actual) ?? null
  }
  return resultado
}

/**
 * Conflicto de interés: es involucrado, es quien reportó con nombre, se excusó, o es
 * jefatura (en cualquier nivel) de un involucrado. Quien está en conflicto nunca es
 * receptor, designado ni respaldo de ese caso.
 */
export function enConflicto(
  p: { employeeId: string | null; email: string },
  h: HechosCaso,
  aristas: readonly AristaMando[],
): boolean {
  const correo = normalizarCorreo(p.email)
  if (h.excusados.some((e) => normalizarCorreo(e) === correo)) return true
  return p.employeeId !== null && enConflictoPorFicha(p.employeeId, h, aristas)
}

/** La parte del conflicto que se decide con la ficha: reportante, involucrado o su jefatura. */
function enConflictoPorFicha(id: string, h: HechosCaso, aristas: readonly AristaMando[]): boolean {
  if (id === h.reportadoPor) return true
  if (h.involucrados.includes(id)) return true
  return h.involucrados.some((inv) => jefaturasDe(aristas, inv).includes(id))
}

/**
 * Designados vigentes sin conflicto. Solo se comprueba por ficha: el designado que se excusa
 * deja de estar vigente en ese momento (Ruling 8), y en relacionCon su correo también cuenta.
 */
export function designadosValidos(h: HechosCaso, aristas: readonly AristaMando[]): string[] {
  return h.designados.filter((id) => !enConflictoPorFicha(id, h, aristas))
}

export function receptoresValidos(h: HechosCaso, receptores: readonly Persona[], aristas: readonly AristaMando[]): Persona[] {
  return receptores.filter((r) => !enConflicto(r, h, aristas))
}

/** Nadie puede atender el caso: cero designados válidos y cero receptores válidos. */
export function hayHueco(h: HechosCaso, receptores: readonly Persona[], aristas: readonly AristaMando[]): boolean {
  return designadosValidos(h, aristas).length === 0 && receptoresValidos(h, receptores, aristas).length === 0
}

/** La relación de quien mira con el caso. El orden de las reglas importa. */
export function relacionCon(
  q: QuienMira,
  h: HechosCaso,
  receptores: readonly Persona[],
  aristas: readonly AristaMando[],
): Relacion {
  if (q.employeeId !== null && q.employeeId === h.reportadoPor) return 'reportante'
  if (!q.empresas.includes(h.empresaId)) return 'ninguna'
  if (enConflicto(q, h, aristas)) return 'ninguna'

  const designados = designadosValidos(h, aristas)
  if (q.employeeId !== null && designados.includes(q.employeeId)) return 'designado'
  if (h.estado === 'archivado') return 'ninguna'

  // Coincide por ficha y por correo; su conflicto ya lo descartó la regla de arriba.
  const correo = normalizarCorreo(q.email)
  const esReceptor = receptores.some(
    (r) => r.employeeId === q.employeeId && normalizarCorreo(r.email) === correo,
  )
  if (esReceptor) return designados.length === 0 ? 'receptor' : 'gestor'

  if (q.adminRrhhExplicito && hayHueco(h, receptores, aristas)) return 'respaldo'
  return 'ninguna'
}

const CAPACIDADES: Record<Relacion, ReadonlySet<Capacidad>> = {
  designado: new Set<Capacidad>(['ver_fila', 'leer_completo', 'escribir', 'cambiar_estado']),
  receptor: new Set<Capacidad>(['ver_fila', 'abrir_recepcion', 'designar']),
  gestor: new Set<Capacidad>(['ver_fila', 'designar']),
  respaldo: new Set<Capacidad>(['ver_fila', 'designar']),
  reportante: new Set<Capacidad>(['ver_como_reportante']),
  ninguna: new Set<Capacidad>(),
}

export function puede(r: Relacion, c: Capacidad): boolean {
  return Object.hasOwn(CAPACIDADES, r) && CAPACIDADES[r].has(c)
}

/** Candidatos a designar sin conflicto con el caso, en el orden en que llegan. */
export function designables(
  h: HechosCaso,
  candidatos: readonly CandidatoDesignable[],
  aristas: readonly AristaMando[],
): CandidatoDesignable[] {
  return candidatos.filter((c) => !enConflicto(c, h, aristas))
}

/** Bajo UMBRAL_ANONIMO personas activas en la empresa, un reporte anónimo no lo es de verdad. */
export function puedeSerAnonimo(activosEnEmpresa: number): boolean {
  return activosEnEmpresa >= UMBRAL_ANONIMO
}
