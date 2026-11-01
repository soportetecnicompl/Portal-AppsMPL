export interface Variacion {
  diferencia: number
  /** `null` cuando el valor anterior era 0: dividir por cero no es un porcentaje. */
  porcentaje: number | null
}

export function variacion(actual: number | null, anterior: number | null): Variacion | null {
  if (actual === null || anterior === null) return null
  const diferencia = actual - anterior
  return { diferencia, porcentaje: anterior === 0 ? null : diferencia / anterior }
}

const coma = (n: number, decimales: number) => n.toFixed(decimales).replace('.', ',')

/** 0.1234 → '12,3 %'. `null` → '—' (no es cero: es "no hay base para calcularlo"). */
export function formatearPorcentaje(n: number | null): string {
  return n === null ? '—' : `${coma(n * 100, 1)} %`
}

/**
 * La variación como texto. Lleva flecha Y signo: el color no es el único portador del sentido.
 * `razon` es para rotación y tasa de ausentismo, donde la diferencia se lee en puntos porcentuales.
 */
export function formatearVariacion(v: Variacion | null, unidad: 'numero' | 'razon' = 'numero'): string {
  if (v === null) return '—'
  if (v.diferencia === 0) return '= sin cambio'
  const flecha = v.diferencia > 0 ? '▲' : '▼'
  const signo = v.diferencia > 0 ? '+' : '-'
  if (unidad === 'razon') return `${flecha} ${signo}${coma(Math.abs(v.diferencia) * 100, 1)} pp`
  const base = `${flecha} ${signo}${Math.abs(v.diferencia)}`
  return v.porcentaje === null
    ? base
    : `${base} (${v.porcentaje > 0 ? '+' : '-'}${coma(Math.abs(v.porcentaje) * 100, 1)} %)`
}
