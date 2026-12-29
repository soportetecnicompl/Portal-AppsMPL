// Días de vacaciones por compensación: las reglas, sin base ni reloj.
//
// Recursos Humanos los agrega directo; la jefatura los PIDE, para su equipo o para sí, y no suman hasta
// que RRHH los aprueba. Nadie se agrega ni se aprueba días a sí mismo, tampoco un administrador: los
// suyos los aprueba otro. El motor que los suma está en `saldo.ts`.

import type { RrhhRole } from './permissions'

export const RUTA_CREDITOS = '/portales/rrhh/vacaciones/compensacion'

export const ESTADOS_CREDITO = ['pendiente', 'aprobada', 'rechazada', 'anulada'] as const
export type EstadoCredito = (typeof ESTADOS_CREDITO)[number]

export const ESTADO_CREDITO_META: Record<EstadoCredito, { label: string; clase: string }> = {
  pendiente: { label: 'Pendiente', clase: 'bg-warning-10 text-warning-150' },
  aprobada: { label: 'Aprobada', clase: 'bg-success-10 text-success-150' },
  rechazada: { label: 'Rechazada', clase: 'bg-error-10 text-error-150' },
  anulada: { label: 'Anulada', clase: 'bg-ink-10 text-ink-60' },
}

export interface Credito {
  id: string
  employee_id: string
  fecha: string
  horas: number | null
  dias_solicitados: number
  dias: number
  motivo: string
  estado: EstadoCredito
  solicitado_por_email: string
  resuelto_por_email: string
  resolucion: string
  anulado_por_email: string
  motivo_anulacion: string
  created_at: string
}

/** Quién agrega directo, aprueba, rechaza y anula. */
export function puedeResolverCreditos(role: RrhhRole): boolean {
  return role === 'admin_rrhh'
}

/** Quién puede registrar uno: RRHH y la jefatura. El colaborador no: se lo pide a su jefatura. */
export function puedeRegistrarCreditos(role: RrhhRole): boolean {
  return puedeResolverCreditos(role) || role === 'jefatura'
}

/**
 * Con qué estado nace. Solo lo que registra RRHH para OTRA persona queda aprobado de una vez; lo de la
 * jefatura, y lo de un administrador para sí mismo, espera a que alguien más lo apruebe.
 */
export function estadoInicial(role: RrhhRole, miEmployeeId: string | null, employeeId: string): 'aprobada' | 'pendiente' {
  return puedeResolverCreditos(role) && miEmployeeId !== employeeId ? 'aprobada' : 'pendiente'
}

/** Si esta persona puede resolver o anular un crédito de `employeeId`. */
export function puedeResolverEste(role: RrhhRole, miEmployeeId: string | null, employeeId: string): boolean {
  return puedeResolverCreditos(role) && miEmployeeId !== employeeId
}

export const MAX_DIAS_CREDITO = 30
export const MAX_HORAS_CREDITO = 744
export const MAX_TEXTO_CREDITO = 500

export interface DatosCredito {
  employeeId: string
  fecha: string
  dias: number
  horas: number | null
  motivo: string
}

/** Los días válidos: de medio en medio, más de cero y hasta el tope. */
export function errorDeDias(dias: number): string | null {
  if (!Number.isFinite(dias) || dias <= 0 || dias > MAX_DIAS_CREDITO || !Number.isInteger(dias * 2)) {
    return `Los días van de medio en medio: 0.5, 1, 1.5… hasta ${MAX_DIAS_CREDITO}`
  }
  return null
}

/** Un texto obligatorio (motivo, rechazo, anulación). */
export function errorDeTexto(texto: string, queFalta: string): string | null {
  const t = texto.trim()
  if (!t) return queFalta
  if (t.length > MAX_TEXTO_CREDITO) return `El motivo no puede pasar de ${MAX_TEXTO_CREDITO} caracteres`
  return null
}

function esFecha(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

export function validarCredito(d: DatosCredito, hoy: string, startDate: string | null): string | null {
  if (!esFecha(d.fecha)) return 'Elegí la fecha que se compensa'
  if (d.fecha > hoy) return 'La fecha que se compensa no puede ser futura: primero se trabaja y después se suma'
  if (startDate && d.fecha < startDate) return `Esa fecha es anterior al ingreso de la persona (${startDate})`
  const horas = d.horas
  if (horas !== null && (!Number.isFinite(horas) || horas <= 0 || horas > MAX_HORAS_CREDITO)) {
    return `Las horas tienen que ser un número mayor que 0 y hasta ${MAX_HORAS_CREDITO}, o quedar vacías`
  }
  return errorDeDias(d.dias) ?? errorDeTexto(d.motivo, 'Escribí qué se compensa: queda en el saldo de la persona')
}

/** «1 día», «2.5 días». */
export function textoDias(dias: number): string {
  return `${dias} ${dias === 1 ? 'día' : 'días'}`
}
