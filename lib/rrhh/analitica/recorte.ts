import type { DetalleAnalitica } from './detalle'

/** Filas máximas por lista que viajan a la pantalla. El Excel trae todas. */
export const TOPE_FILAS = 1000

export type ListaClave = keyof DetalleAnalitica

/**
 * Recorta cada lista al tope para no mandar miles de filas al navegador (la de ausencias, en un
 * rango largo). Conserva el total REAL de cada lista para que la pantalla pueda decir "Mostrando
 * 1000 de N". No muta la entrada.
 */
export function recortarDetalle(
  d: DetalleAnalitica, tope: number = TOPE_FILAS,
): { detalle: DetalleAnalitica; totales: Record<ListaClave, number> } {
  const claves = Object.keys(d) as ListaClave[]
  const detalle = {} as Record<string, unknown[]>
  const totales = {} as Record<ListaClave, number>
  for (const k of claves) {
    const lista = d[k] as unknown[]
    totales[k] = lista.length
    detalle[k] = lista.length > tope ? lista.slice(0, tope) : lista
  }
  return { detalle: detalle as unknown as DetalleAnalitica, totales }
}
