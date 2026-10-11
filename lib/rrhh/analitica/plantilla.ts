import { antiguedad } from '@/lib/rrhh/organigrama'
import { sumarDias } from '@/lib/rrhh/tablero'
import type { PersonaAnalitica, Rango } from './tipos'

/**
 * Plantilla y movimiento de personal. Todo se deriva de `start_date` y `end_date`: reconstruir el
 * pasado no necesita una tabla de snapshots.
 *
 * `end_date` es el día en que la persona deja de estar: en esa fecha ya no cuenta en la plantilla y
 * esa misma fecha es su baja. Por eso la plantilla INICIAL de un periodo es la del día anterior al
 * `desde`, y con esa convención cierra la cuenta: final = inicial + altas − bajas.
 */

/** Inactivo sin fecha de baja: no se sabe CUÁNDO salió, y inventar una fecha falsea todo el pasado. */
export function sinFechaDeBaja(p: PersonaAnalitica): boolean {
  return p.estado_laboral === 'inactivo' && !p.end_date
}

/**
 * Persona que no se puede ubicar en el tiempo: sin fecha de ingreso, inactiva sin fecha de baja, o con
 * la baja antes del ingreso. Queda fuera de todos los conteos (plantilla, altas y bajas) y se reporta
 * en el aviso de datos incompletos. Baja el mismo día del ingreso es coherente.
 */
export function fechasIncompletas(p: PersonaAnalitica): boolean {
  return !p.start_date || sinFechaDeBaja(p) || (!!p.end_date && p.end_date < p.start_date)
}

export function estaEnPlantilla(p: PersonaAnalitica, f: string): boolean {
  if (!p.start_date || fechasIncompletas(p)) return false
  return p.start_date <= f && (!p.end_date || p.end_date > f)
}

export function plantillaA(personas: readonly PersonaAnalitica[], f: string): PersonaAnalitica[] {
  return personas.filter(p => estaEnPlantilla(p, f))
}

const dentro = (fecha: string | null, r: Rango) => !!fecha && fecha >= r.desde && fecha <= r.hasta

export function altasEn(personas: readonly PersonaAnalitica[], r: Rango): PersonaAnalitica[] {
  return personas.filter(p => !fechasIncompletas(p) && dentro(p.start_date, r))
}

export function bajasEn(personas: readonly PersonaAnalitica[], r: Rango): PersonaAnalitica[] {
  return personas.filter(p => !fechasIncompletas(p) && dentro(p.end_date, r))
}

export function plantillaInicial(personas: readonly PersonaAnalitica[], r: Rango): number {
  return plantillaA(personas, sumarDias(r.desde, -1)).length
}

export function plantillaFinal(personas: readonly PersonaAnalitica[], r: Rango): number {
  return plantillaA(personas, r.hasta).length
}

export function plantillaPromedio(personas: readonly PersonaAnalitica[], r: Rango): number {
  return (plantillaInicial(personas, r) + plantillaFinal(personas, r)) / 2
}

/** Bajas entre plantilla promedio. Sin base (promedio 0) no hay rotación: `null`, no 0 ni infinito. */
export function rotacion(bajas: number, promedio: number): number | null {
  return promedio > 0 ? bajas / promedio : null
}

/** Meses cumplidos promedio, a la fecha `f`, de quienes están en plantilla ese día. */
export function antiguedadPromedioMeses(personas: readonly PersonaAnalitica[], f: string): number | null {
  const meses = plantillaA(personas, f)
    .map(p => antiguedad(p.start_date, f))
    .filter((a): a is NonNullable<typeof a> => a !== null)
    .map(a => a.anios * 12 + a.meses)
  if (meses.length === 0) return null
  return meses.reduce((s, m) => s + m, 0) / meses.length
}

/** Personas con fechas que no se pueden ubicar (ver `fechasIncompletas`): las que el aviso reporta. */
export function datosIncompletos(personas: readonly PersonaAnalitica[]): number {
  return personas.filter(fechasIncompletas).length
}

export interface Desglose {
  clave: string | null
  valor: number
}

export function desglosarPlantilla(
  personas: readonly PersonaAnalitica[],
  f: string,
  por: 'departamento_id' | 'sede' | 'empresa_id',
): Desglose[] {
  const cuenta = new Map<string | null, number>()
  for (const p of plantillaA(personas, f)) {
    const clave = p[por] || null
    cuenta.set(clave, (cuenta.get(clave) ?? 0) + 1)
  }
  return [...cuenta].map(([clave, valor]) => ({ clave, valor })).sort((a, b) => b.valor - a.valor)
}
