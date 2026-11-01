import { ESTADO_SOLICITUD_META } from '../estados-solicitud'
import { rondaTerminada } from './destino'
import { CORTES_RESULTADO, type CorteResultados, type EstadoRonda } from './tipos'

/**
 * Lo que la tabla de rondas hace con sus filas antes de pintarlas: el estado que se muestra, los
 * filtros, el "Ver más" y el rango de fechas abreviado.
 *
 * Módulo PURO: sin React, sin IO y sin `Date` (las fechas son 'AAAA-MM-DD' y se leen como texto).
 */

/**
 * El estado que ve la gente. "Terminada" no existe en la base: es una ronda abierta cuyo cierre ya
 * pasó. No hay "eliminada": eliminar borra el borrador de la base, así que nunca llega a la lista.
 */
export type EstadoVisible = 'borrador' | 'abierta' | 'terminada' | 'cerrada'
export const ORDEN_ESTADOS: readonly EstadoVisible[] = ['borrador', 'abierta', 'terminada', 'cerrada']

/**
 * El color acompaña; lo que dice el estado es siempre el texto. Los colores de las solicitudes de
 * RRHH, con el texto un tono más oscuro donde el de ellas no llega a AA sobre su fondo.
 */
export const ESTADO_RONDA_META: Record<EstadoVisible, { label: string; color: string; bg: string; dot: string }> = {
  borrador: { ...ESTADO_SOLICITUD_META.borrador, label: 'Borrador' },
  abierta: { ...ESTADO_SOLICITUD_META.pendiente_rrhh, label: 'Abierta' },
  /** Ámbar: ya no recibe respuestas, pero falta cerrarla (y mezclar sus respuestas). */
  terminada: { ...ESTADO_SOLICITUD_META.pendiente, color: 'text-warning-200', label: 'Terminada' },
  cerrada: { ...ESTADO_SOLICITUD_META.aprobada, color: 'text-success-200', label: 'Cerrada' },
}

export function estadoVisible(
  r: { estado: EstadoRonda; abre: string | null; cierra: string | null }, hoy: string,
): EstadoVisible {
  return r.estado === 'abierta' && rondaTerminada(r, hoy) ? 'terminada' : r.estado
}

/** Lo que los filtros miran de una ronda. */
export interface RondaFiltrable {
  nombre: string
  estado: EstadoRonda
  abre: string | null
  cierra: string | null
  destino: string
  corte: CorteResultados
}

/** Vacío = "Todos". */
export interface FiltrosRondas {
  estado: EstadoVisible | ''
  destino: string
  corte: CorteResultados | ''
  texto: string
}

export const SIN_FILTROS: FiltrosRondas = { estado: '', destino: '', corte: '', texto: '' }

/** Sin mayúsculas ni tildes: "exito" encuentra "ÉXITO". */
function normalizar(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
}

export function hayFiltros(f: FiltrosRondas): boolean {
  return f.estado !== '' || f.destino !== '' || f.corte !== '' || normalizar(f.texto) !== ''
}

/** Las rondas que cumplen TODOS los filtros, en el orden en que llegaron. */
export function filtrarRondas<T extends RondaFiltrable>(rondas: readonly T[], f: FiltrosRondas, hoy: string): T[] {
  const texto = normalizar(f.texto)
  return rondas.filter(r =>
    (f.estado === '' || estadoVisible(r, hoy) === f.estado) &&
    (f.destino === '' || r.destino === f.destino) &&
    (f.corte === '' || r.corte === f.corte) &&
    (texto === '' || normalizar(r.nombre).includes(texto)),
  )
}

/**
 * Las opciones de cada filtro: solo las que aparecen en las rondas. La elegida se conserva aunque ya
 * no quede ninguna fila con ella (p. ej. tras eliminar el único borrador), para que el selector no
 * muestre "Todos" mientras filtra por otra cosa.
 */
export function opcionesDeFiltro(
  rondas: readonly RondaFiltrable[], hoy: string, elegidos: FiltrosRondas,
): { estados: EstadoVisible[]; destinos: string[]; cortes: CorteResultados[] } {
  const estados = new Set<EstadoVisible>(rondas.map(r => estadoVisible(r, hoy)))
  const destinos = new Set(rondas.map(r => r.destino))
  const cortes = new Set(rondas.map(r => r.corte))
  if (elegidos.estado) estados.add(elegidos.estado)
  if (elegidos.destino) destinos.add(elegidos.destino)
  if (elegidos.corte) cortes.add(elegidos.corte)
  return {
    estados: ORDEN_ESTADOS.filter(e => estados.has(e)),
    destinos: [...destinos].sort((a, b) => a.localeCompare(b, 'es')),
    cortes: CORTES_RESULTADO.filter(c => cortes.has(c)),
  }
}

/** Cuántas filas muestra la tabla de entrada, y cuántas suma cada "Ver más". */
export const TAMANO_PAGINA = 20

export function primeras<T>(filas: readonly T[], tope: number): { visibles: T[]; restantes: number } {
  return { visibles: filas.slice(0, tope), restantes: Math.max(0, filas.length - tope) }
}

/** El tope después de un "Ver más": 20 más, sin pasarse del total ni bajar de una página. */
export function verMas(tope: number, total: number): number {
  return Math.max(TAMANO_PAGINA, Math.min(tope + TAMANO_PAGINA, total))
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const

function partes(iso: string): { d: number; m: string; a: string } | null {
  const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  const mes = x ? MESES[Number(x[2]) - 1] : undefined
  const dia = x ? Number(x[3]) : 0
  if (!x || !mes || dia < 1 || dia > 31) return null
  return { d: dia, m: mes, a: x[1]! }
}

function completa(iso: string): string {
  const p = partes(iso)
  return p ? `${p.d} ${p.m} ${p.a}` : '—'
}

/**
 * "23–31 oct 2026", "23 oct – 5 nov 2026" o "20 dic 2026 – 10 ene 2027": lo que se repite entre
 * las dos fechas se escribe una vez.
 */
export function rangoAbreviado(abre: string | null, cierra: string | null): string {
  if (!abre && !cierra) return 'Sin fechas'
  if (!cierra) return `Desde ${completa(abre!)}`
  if (!abre) return `Hasta ${completa(cierra)}`
  const a = partes(abre)
  const c = partes(cierra)
  if (!a || !c || a.a !== c.a) return `${completa(abre)} – ${completa(cierra)}`
  if (a.m !== c.m) return `${a.d} ${a.m} – ${c.d} ${c.m} ${c.a}`
  if (a.d === c.d) return completa(cierra)
  return `${a.d}–${c.d} ${c.m} ${c.a}`
}
