/**
 * Resolver `{{marcadores}}` contra datos: la regla que comparten el contrato y las constancias.
 *
 * Un marcador sin dato NUNCA sale en blanco: deja una marca visible y se reporta en `faltantes`. Un
 * marcador que el sistema no conoce tampoco pasa como literal: se reporta en `desconocidos`. Quien
 * llama decide —la vista previa muestra el "casi documento", la emisión se niega—; esta función no
 * lanza. Los valores reemplazados no se vuelven a escanear.
 *
 * Módulo PURO: sin IO y sin `new Date()`.
 */

/** El patrón de un marcador. Se aceptan espacios adentro: `{{ colaborador }}`, y mayúsculas. */
const MARCADOR = /\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi

/** Los datos con que se resuelve. Un valor vacío o nulo cuenta como FALTANTE, no como blanco. */
export type DatosMarcadores = Partial<Record<string, string | null>>

export interface Resolucion {
  /** El texto con los marcadores reemplazados. Los que faltaron llevan una marca visible. */
  cuerpo: string
  /** Marcadores conocidos que el texto usa y para los que no había dato. */
  faltantes: string[]
  /** Marcadores que el texto usa y el sistema no conoce. Casi siempre, un error de tecleo. */
  desconocidos: string[]
  /** Marcadores conocidos que se resolvieron bien. */
  usados: string[]
}

/** Lo que queda en el texto cuando falta un dato. Se ve, y por eso no pasa inadvertido. */
export function marcaDeFaltante(clave: string): string {
  return `«FALTA: ${clave}»`
}

/** Lo que queda en el texto cuando el marcador no existe. */
export function marcaDeDesconocido(clave: string): string {
  return `«DESCONOCIDO: ${clave}»`
}

export function resolverMarcadores(
  plantilla: string,
  datos: DatosMarcadores,
  conocidos: ReadonlySet<string>,
): Resolucion {
  const faltantes = new Set<string>()
  const desconocidos = new Set<string>()
  const usados = new Set<string>()

  // Un solo replace con callback: el valor devuelto no se vuelve a escanear.
  const cuerpo = plantilla.replace(MARCADOR, (_, bruta: string) => {
    const clave = bruta.toLowerCase()
    if (!conocidos.has(clave)) {
      desconocidos.add(clave)
      return marcaDeDesconocido(clave)
    }
    const valor = (datos[clave] ?? '').trim()
    if (valor === '') {
      faltantes.add(clave)
      return marcaDeFaltante(clave)
    }
    usados.add(clave)
    return valor
  })

  return {
    cuerpo,
    faltantes: [...faltantes].sort(),
    desconocidos: [...desconocidos].sort(),
    usados: [...usados].sort(),
  }
}

/** ¿Se puede emitir? Solo con texto y sin nada sin resolver. */
export function sinPendientes(r: Resolucion): boolean {
  return r.cuerpo.trim() !== '' && r.faltantes.length === 0 && r.desconocidos.length === 0
}

/** Lo pendiente, en una frase para el mensaje de error. */
export function describirPendientes(r: Resolucion): string {
  if (r.cuerpo.trim() === '') return 'la plantilla está vacía'
  return [
    r.faltantes.length > 0 ? `faltan datos: ${r.faltantes.join(', ')}` : '',
    r.desconocidos.length > 0 ? `la plantilla usa marcadores que no existen: ${r.desconocidos.join(', ')}` : '',
  ].filter(Boolean).join('; ')
}
