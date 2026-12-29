// La alerta a la jefatura por días de vacaciones acumulados: a quién se le avisa y qué se le dice.
// Sin base ni reloj. El envío y la reserva están en `alerta-jefatura-server.ts`.

import { normalizarEmail } from './alcance'
import { textoDias } from './creditos'
import type { CandidatoRrhh } from './notificaciones'

export const CLAVE_ALERTA_JEFATURA = 'vacaciones.alerta_jefatura_dias'

export interface PersonaAlerta {
  employeeId: string
  nombre: string
  empresaId: string
  /** El correo de su jefatura directa en el padrón, o '' si no tiene. */
  jefeEmail: string
  disponible: number
  /** Años de servicio cumplidos: al cumplir otro, se vuelve a avisar. */
  anios: number
}

export interface GrupoAlerta {
  empresaId: string
  destinatarios: string[]
  /** De más días a menos. */
  personas: PersonaAlerta[]
}

/** Una vez por persona, umbral y año de servicio. */
export function claveDeAlerta(p: Pick<PersonaAlerta, 'employeeId' | 'anios'>, umbral: number): string {
  return `alerta_jefatura:${p.employeeId}:${umbral}:${p.anios}`
}

/**
 * A quién le toca enterarse de esta persona: su jefatura directa si puede entrar al portal y ver a su
 * equipo; si no, la administración de Recursos Humanos de esa empresa.
 */
export function destinatariosDeAlerta(p: PersonaAlerta, candidatos: readonly CandidatoRrhh[]): string[] {
  const enSuEmpresa = candidatos.filter(c =>
    c.activo && normalizarEmail(c.email) !== '' && (c.empresas === 'todas' || c.empresas.includes(p.empresaId)))
  const jefe = normalizarEmail(p.jefeEmail)
  if (jefe !== '' && enSuEmpresa.some(c => c.role !== 'colaborador' && normalizarEmail(c.email) === jefe)) return [jefe]
  return [...new Set(enSuEmpresa.filter(c => c.role === 'admin_rrhh').map(c => normalizarEmail(c.email)))].sort()
}

/**
 * Quienes llegan al umbral y no se han avisado, agrupados por empresa y destinatarios: un aviso con la
 * lista, no uno por persona. `sinDestinatario` cuenta a quienes no tienen a nadie a quien avisarle.
 */
export function agruparAlertas(
  personas: readonly PersonaAlerta[],
  umbral: number,
  candidatos: readonly CandidatoRrhh[],
  yaAvisadas: ReadonlySet<string>,
): { grupos: GrupoAlerta[]; sinDestinatario: number } {
  const grupos = new Map<string, GrupoAlerta>()
  let sinDestinatario = 0
  for (const p of personas) {
    if (p.disponible < umbral || yaAvisadas.has(claveDeAlerta(p, umbral))) continue
    const destinatarios = destinatariosDeAlerta(p, candidatos)
    if (destinatarios.length === 0) { sinDestinatario++; continue }
    const llave = `${p.empresaId}|${destinatarios.join(',')}`
    const g = grupos.get(llave) ?? { empresaId: p.empresaId, destinatarios, personas: [] }
    g.personas.push(p)
    grupos.set(llave, g)
  }
  for (const g of grupos.values()) {
    g.personas.sort((a, b) => b.disponible - a.disponible || a.nombre.localeCompare(b.nombre, 'es'))
  }
  return { grupos: [...grupos.values()], sinDestinatario }
}

export function textosDeAlerta(
  personas: readonly PersonaAlerta[], umbral: number,
): { asunto: string; cuerpo: string; lista: string[] } {
  const nombre = (p: PersonaAlerta) => p.nombre.replace(/\s+/g, ' ').trim()
  const uno = personas.length === 1
  const quienes = uno ? `${nombre(personas[0]!)} tiene` : `${personas.length} personas tienen`
  return {
    asunto: `Vacaciones acumuladas: ${quienes} ${textoDias(umbral)} o más`,
    cuerpo: `${quienes} ${textoDias(umbral)} o más de vacaciones disponibles. Conviene organizar su descanso.`,
    lista: personas.map(p => `${nombre(p)}: ${textoDias(p.disponible)}`),
  }
}
