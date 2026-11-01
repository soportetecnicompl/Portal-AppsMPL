/**
 * Propone la dirección de una cuenta nueva. PROPONE: el formulario la deja editar.
 *
 * Módulo puro. Los casos que lo justifican son los apellidos compuestos —en Honduras casi todo el
 * mundo tiene dos— y las tildes y eñes, que Google acepta en el buzón pero nadie quiere tipear.
 */

/** Quita tildes, baja a minúsculas y descarta lo que no sea letra o número. */
function limpiar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** La primera palabra de un nombre o apellido compuesto. */
function primeraPalabra(texto: string): string {
  return limpiar(texto.trim().split(/\s+/)[0] ?? '')
}

export function proponerCorreo(nombre: string, apellido: string, dominio: string): string {
  const n = primeraPalabra(nombre)
  const a = primeraPalabra(apellido)
  const local = [n, a].filter(Boolean).join('.')
  if (!local) return ''

  const d = dominio.trim().toLowerCase().replace(/^@/, '')
  return `${local}@${d}`
}
