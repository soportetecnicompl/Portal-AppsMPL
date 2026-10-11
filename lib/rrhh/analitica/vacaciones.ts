import { diferenciaEnDias } from '@/lib/rrhh/tablero'
import type { Desglose } from './plantilla'

/** Más de esto es acumulación a vigilar. Constante a propósito: es una política de la empresa. */
export const UMBRAL_SALDO_DIAS = 30
export const VENTANA_VENCIMIENTO_DIAS = 90

/** Lo que la analítica necesita del saldo de una persona (se arma desde `SaldoDeColaborador`). */
export interface SaldoAnalitico {
  employee_id: string
  departamentoId: string | null
  disponible: number
  /** El primer vencimiento próximo, o `null` si no hay nada por vencerse. */
  vencimiento: { numero: number; dias: number; fecha: string } | null
}

export function saldoTotal(saldos: readonly SaldoAnalitico[]): number {
  return saldos.reduce((s, x) => s + x.disponible, 0)
}

export function saldoPorDepartamento(saldos: readonly SaldoAnalitico[]): Desglose[] {
  const porDepto = new Map<string | null, number>()
  for (const s of saldos) porDepto.set(s.departamentoId, (porDepto.get(s.departamentoId) ?? 0) + s.disponible)
  return [...porDepto].map(([clave, valor]) => ({ clave, valor })).sort((a, b) => b.valor - a.valor)
}

export function sobreUmbral(saldos: readonly SaldoAnalitico[], umbral = UMBRAL_SALDO_DIAS): SaldoAnalitico[] {
  return saldos.filter(s => s.disponible > umbral)
}

export function porVencer(
  saldos: readonly SaldoAnalitico[], hoy: string, ventana = VENTANA_VENCIMIENTO_DIAS,
): SaldoAnalitico[] {
  return saldos
    .filter(s => {
      if (s.vencimiento === null) return false
      const dias = diferenciaEnDias(hoy, s.vencimiento.fecha)
      return dias >= 0 && dias <= ventana // un vencimiento ya pasado no está "por vencer"
    })
    .sort((a, b) => a.vencimiento!.fecha.localeCompare(b.vencimiento!.fecha))
}
