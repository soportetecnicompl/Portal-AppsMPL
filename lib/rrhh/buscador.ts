// La regla pura del buscador de RRHH: qué es una consulta válida y cuándo un texto coincide.
//
// Módulo PURO: sin 'server-only' y sin React. Compara con `includes` sobre texto plegado, nunca
// con RegExp ni `ilike`: lo que escribe la persona es siempre texto literal, así que '%', '_' o
// '(' no son comodines ni metacaracteres.

import type { SeccionMenuRrhh } from './menu'

export const TOPE_POR_GRUPO = 8
export const MIN_CONSULTA = 2
export const MAX_CONSULTA = 60

export type GrupoBusqueda = 'pantallas' | 'personas' | 'solicitudes'

export interface ResultadoBusqueda {
  grupo: GrupoBusqueda
  clave: string
  titulo: string
  detalle: string
  href: string
}

export interface ResultadosBusqueda {
  pantallas: ResultadoBusqueda[]
  personas: ResultadoBusqueda[]
  solicitudes: ResultadoBusqueda[]
}

/** Recorta, colapsa espacios y descarta lo demasiado corto. Recorta a MAX_CONSULTA. */
export function normalizarConsulta(crudo: string): string | null {
  const limpia = crudo.trim().replace(/\s+/g, ' ')
  if (limpia.length < MIN_CONSULTA) return null
  return limpia.slice(0, MAX_CONSULTA)
}

/** Minúsculas y sin diacríticos: "José Núñez" → "jose nunez". */
export function plegar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** ¿Cada palabra de la consulta aparece, literal, en el texto? */
export function coincide(texto: string, consulta: string): boolean {
  const pajar = plegar(texto)
  const palabras = plegar(consulta).split(/\s+/).filter(Boolean)
  return palabras.length > 0 && palabras.every(p => pajar.includes(p))
}

export function topar<T>(lista: readonly T[]): T[] {
  return lista.slice(0, TOPE_POR_GRUPO)
}

/** Lugares que se le guardan a cada clase presente al mezclar: ninguna se queda en cero. */
export const RESERVA_POR_CLASE = 2

/**
 * Une varias clases de resultados (solicitudes, incapacidades, trámites) en un solo grupo: por fecha
 * descendente, el empate por clave (siempre el mismo orden), topado en TOPE_POR_GRUPO y con al menos
 * RESERVA_POR_CLASE lugares para cada clase que trajo algo, para que doce solicitudes no tapen el
 * único trámite que coincide.
 */
export function mezclarPorFecha<T>(
  clases: readonly (readonly T[])[],
  fecha: (t: T) => string,
  clave: (t: T) => string,
): T[] {
  const orden = (a: T, b: T) => {
    const fa = fecha(a), fb = fecha(b)
    if (fa !== fb) return fa < fb ? 1 : -1
    const ca = clave(a), cb = clave(b)
    return ca < cb ? -1 : ca > cb ? 1 : 0
  }
  const ordenadas = clases.map(c => [...c].sort(orden))
  const elegidas = new Set<T>(ordenadas.flatMap(c => c.slice(0, RESERVA_POR_CLASE)))
  for (const t of ordenadas.flat().sort(orden)) {
    if (elegidas.size >= TOPE_POR_GRUPO) break
    elegidas.add(t)
  }
  return topar([...elegidas].sort(orden))
}

/** ¿Es un número de trámite (AAAA-NNNN o más dígitos, como el CHECK de `rrhh_tramites.numero`)? */
export function pareceNumeroDeTramite(palabra: string): boolean {
  return /^\d{4}-\d{4,}$/.test(palabra)
}

/**
 * Entradas del menú que el buscador nunca devuelve. Los casos confidenciales no salen de su
 * pantalla: ni siquiera el enlace aparece en el buscador, se busque lo que se busque.
 */
export const CLAVES_FUERA_DEL_BUSCADOR: readonly string[] = ['casos']

/** Las pantallas del menú de quien busca cuyo nombre o sección coinciden. */
export function pantallasQueCoinciden(
  secciones: readonly SeccionMenuRrhh[],
  consulta: string,
): ResultadoBusqueda[] {
  const encontradas: ResultadoBusqueda[] = []
  for (const seccion of secciones) {
    for (const item of seccion.items) {
      if (CLAVES_FUERA_DEL_BUSCADOR.includes(item.clave)) continue
      if (coincide(item.label, consulta) || coincide(seccion.title, consulta)) {
        encontradas.push({
          grupo: 'pantallas',
          clave: item.clave,
          titulo: item.label,
          detalle: seccion.title,
          href: item.href,
        })
      }
    }
  }
  return topar(encontradas)
}
