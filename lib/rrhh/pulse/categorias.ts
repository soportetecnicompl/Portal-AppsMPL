/**
 * Las categorías de las preguntas del Pulse: texto libre, pero agrupado y comparado sin distinguir
 * mayúsculas, tildes ni espacios sobrantes, para que "por sede" no sea otra categoría que "Por sede".
 *
 * Puro y sin dependencias de servidor: lo usan el catálogo, el formulario de ronda y la acción que
 * guarda una pregunta (que vuelve a unificar, para no depender del navegador).
 */

export const TITULO_SIN_CATEGORIA = 'Sin categoría'

/** Sin espacios al principio ni al final, y uno solo entre palabras. */
function limpiar(categoria: string): string {
  return categoria.trim().replace(/\s+/g, ' ')
}

/** La clave de comparación: sin tildes, en minúsculas y sin espacios sobrantes. */
function clave(categoria: string): string {
  return limpiar(categoria).normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es')
}

export function mismaCategoria(a: string, b: string): boolean {
  return clave(a) === clave(b)
}

export interface GrupoCategoria<T> {
  /** La forma de la primera pregunta del grupo (por orden), limpia; '' para las sin categoría. */
  categoria: string
  /** Lo que se muestra de encabezado: la categoría, o "Sin categoría". */
  titulo: string
  preguntas: T[]
}

/**
 * Agrupa por categoría. Los grupos salen en el orden de su primera pregunta (por `orden`), las
 * preguntas de cada grupo por `orden` (estable: a igual orden, como llegaron), y las sin categoría
 * en un grupo al final.
 */
export function agruparPorCategoria<T extends { categoria: string; orden: number }>(
  preguntas: readonly T[],
): GrupoCategoria<T>[] {
  const ordenadas = [...preguntas].sort((a, b) => a.orden - b.orden)
  const grupos = new Map<string, GrupoCategoria<T>>()
  for (const p of ordenadas) {
    const k = clave(p.categoria)
    let g = grupos.get(k)
    if (!g) {
      const categoria = limpiar(p.categoria)
      g = { categoria, titulo: categoria || TITULO_SIN_CATEGORIA, preguntas: [] }
      grupos.set(k, g)
    }
    g.preguntas.push(p)
  }
  const sin = grupos.get('')
  grupos.delete('')
  return sin ? [...grupos.values(), sin] : [...grupos.values()]
}

/** Las categorías distintas, una vez cada una, en el orden de los grupos, sin la vacía. */
export function categoriasExistentes(preguntas: readonly { categoria: string; orden: number }[]): string[] {
  return agruparPorCategoria(preguntas).map(g => g.categoria).filter(Boolean)
}

/**
 * La categoría con la que se guarda lo escrito: si coincide con una existente salvo mayúsculas,
 * tildes o espacios, la existente; si no, lo escrito sin espacios sobrantes.
 */
export function unificarCategoria(escrita: string, existentes: readonly string[]): string {
  const limpia = limpiar(escrita)
  if (!limpia) return ''
  const igual = existentes.find(e => limpiar(e) && mismaCategoria(e, limpia))
  return igual === undefined ? limpia : limpiar(igual)
}
