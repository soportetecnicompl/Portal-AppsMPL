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

/** Las pantallas del menú de quien busca cuyo nombre o sección coinciden. */
export function pantallasQueCoinciden(
  secciones: readonly SeccionMenuRrhh[],
  consulta: string,
): ResultadoBusqueda[] {
  const encontradas: ResultadoBusqueda[] = []
  for (const seccion of secciones) {
    for (const item of seccion.items) {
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
