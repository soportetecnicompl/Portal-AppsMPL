import { diferenciaEnDias } from '@/lib/rrhh/tablero'
import { diaEnHonduras } from './dia-en-honduras'
import type { Rango } from './tipos'

/**
 * Contratos por vencer, evaluaciones y procesos. NADA de compensación: `ContratoAnalitico` no tiene
 * campo de salario, y la consulta del servidor tampoco lo pide (ver columnas.ts).
 */
export interface ContratoAnalitico {
  employee_id: string
  tipo: string
  fecha_fin: string | null
  vigente: boolean
}

export interface EvaluacionAnalitica {
  employee_id: string
  estado: string
  periodo?: string
  enviada_el: string | null
  created_at: string
}

export interface ProcesoAnalitico {
  employee_id: string
  tipo: string
  estado: string
  fecha_objetivo?: string | null
}

/**
 * Los contratos vigentes con fecha de fin, repartidos por cuánto falta: 0-30, 31-60 y 61-90 días.
 * Uno vigente cuya fecha ya pasó es un "vencido sin cerrar": un dato sucio que RRHH debe resolver.
 */
export function cubetasDeVencimiento(contratos: readonly ContratoAnalitico[], hoy: string) {
  let vencidos = 0, d30 = 0, d60 = 0, d90 = 0
  const proximos: ContratoAnalitico[] = []
  for (const c of contratos) {
    if (!c.vigente || !c.fecha_fin) continue
    const dias = diferenciaEnDias(hoy, c.fecha_fin)
    if (dias < 0) { vencidos++; continue }
    if (dias > 90) continue
    if (dias <= 30) d30++
    else if (dias <= 60) d60++
    else d90++
    proximos.push(c)
  }
  proximos.sort((a, b) => a.fecha_fin!.localeCompare(b.fecha_fin!))
  return { vencidos, d30, d60, d90, proximos }
}

/** `periodo` es texto libre en la base: se cuenta por la fecha de creación dentro del rango. */
export function evaluacionesDelPeriodo(evals: readonly EvaluacionAnalitica[], r: Rango) {
  const cuenta = { borrador: 0, enviada: 0, firmada: 0 }
  for (const e of evals) {
    const dia = diaEnHonduras(e.created_at)
    if (dia < r.desde || dia > r.hasta) continue
    if (e.estado === 'borrador' || e.estado === 'enviada' || e.estado === 'firmada') cuenta[e.estado]++
  }
  return cuenta
}

/** Enviadas y sin firmar hace MÁS de `dias` días (30 días justos todavía no cuentan). */
export function evaluacionesSinFirmar(evals: readonly EvaluacionAnalitica[], hoy: string, dias = 30): number {
  return evals.filter(
    e => e.estado === 'enviada' && e.enviada_el && diferenciaEnDias(diaEnHonduras(e.enviada_el), hoy) > dias,
  ).length
}

export function procesosEnCurso(procesos: readonly ProcesoAnalitico[]) {
  const cuenta = { onboarding: 0, offboarding: 0 }
  for (const p of procesos) {
    if (p.estado !== 'abierto' && p.estado !== 'bloqueado') continue
    if (p.tipo === 'onboarding' || p.tipo === 'offboarding') cuenta[p.tipo]++
  }
  return cuenta
}
