/**
 * Detecta la receta del botón azul copiada a mano: una misma línea con `bg-brand-hover`,
 * `text-ink-0`, `rounded-sm` y `font-semibold`. Los estados activos de pestañas y filtros llevan
 * `bg-brand-hover text-ink-0` pero no `rounded-sm` ni `font-semibold` en esa línea, y las insignias
 * son `rounded-full`: no coinciden.
 *
 * Se parte por `/\r?\n/` y no por línea vacía: con CRLF (Windows) un corte por `\n\n` nunca coincide
 * y el test pasaría en verde sin mirar nada.
 */
const PIEZAS = ['bg-brand-hover', 'text-ink-0', 'rounded-sm', 'font-semibold']

export function lineaTieneRecetaDeBoton(linea: string): boolean {
  return PIEZAS.every(p => linea.includes(p))
}

export function buscarRecetas(contenido: string): number[] {
  const lineas = contenido.split(/\r?\n/)
  const halladas: number[] = []
  lineas.forEach((l, i) => { if (lineaTieneRecetaDeBoton(l)) halladas.push(i + 1) })
  return halladas
}
