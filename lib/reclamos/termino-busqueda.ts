/** Dígitos, espacios y guiones: candidato a ser una identidad. */
const SOLO_NUMERICO = /^[\d\s-]+$/

/**
 * Devuelve la identidad formateada (####-####-#####) cuando el término de
 * búsqueda es una identidad — 13 dígitos, con o sin guiones — y null cuando
 * es otra cosa (nombre, número de póliza, etc.). El flujo consultar-polizas
 * hace la misma detección del lado n8n.
 */
export function identidadDelTermino(termino: string): string | null {
  const t = termino.trim()
  if (!t || !SOLO_NUMERICO.test(t)) return null
  const d = t.replace(/\D/g, '')
  if (d.length !== 13) return null
  return `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8)}`
}

/**
 * Formatea el campo de búsqueda mientras se escribe: agrega los guiones de
 * identidad solo al completarse los 13 dígitos. Un número de póliza corto o
 * un nombre pasan intactos — partirlos con guiones rompería la búsqueda.
 */
export function formatTerminoBusqueda(valor: string): string {
  return identidadDelTermino(valor) ?? valor
}
