import { fechaEnHonduras } from '@/lib/fechas'

export const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

export type ResultadoFecha =
  | { ok: true; aviso?: string }
  | { ok: false; error: string }

/** Convierte 'YYYY-MM-DD' a Date, o null si no es una fecha usable. */
function aFecha(v?: string): Date | null {
  if (!v || !FECHA_ISO.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Valida la fecha del gasto. Dos reglas distintas, a propósito:
 * vacía o futura bloquean —son errores de captura—; fuera de la vigencia
 * solo avisa, porque el gasto puede ser legítimo y la vigencia que devuelve
 * el flujo de pólizas no siempre está al día.
 *
 * `hoy` se recibe como parámetro en lugar de leer el reloj, para que la
 * función sea pura y el test no dependa del día en que se corra.
 */
export function validarFechaGasto(
  fecha: string,
  hoy: string,
  vigenciaDesde?: string,
  vencimiento?: string,
): ResultadoFecha {
  if (!fecha.trim()) return { ok: false, error: 'La fecha del gasto es requerida' }

  const f = aFecha(fecha)
  if (!f) return { ok: false, error: 'La fecha del gasto no es válida (formato AAAA-MM-DD)' }

  const h = aFecha(hoy)
  if (h && f.getTime() > h.getTime()) {
    return { ok: false, error: 'La fecha del gasto no puede ser futura' }
  }

  const desde = aFecha(vigenciaDesde)
  const hasta = aFecha(vencimiento)
  if ((desde && f.getTime() < desde.getTime()) || (hasta && f.getTime() > hasta.getTime())) {
    return {
      ok: true,
      aviso: 'La fecha del gasto queda fuera de la vigencia de la póliza. Verifica antes de continuar: la aseguradora podría rechazarlo.',
    }
  }

  return { ok: true }
}

/** Fecha de hoy en 'YYYY-MM-DD', para pasarla como `hoy`. En hora de Honduras (ver @/lib/fechas). */
export function hoyISO(): string {
  return fechaEnHonduras()
}
