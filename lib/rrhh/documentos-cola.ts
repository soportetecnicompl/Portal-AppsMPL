/**
 * Lógica pura de la cola de subida de documentos del expediente y de su vista previa.
 *
 * Módulo PURO, como documentos.ts: no toca el DOM ni `File`. Por eso recibe una forma mínima
 * (`ArchivoSoltado`) en vez de `File`: un `File` real la cumple, y las pruebas no necesitan
 * fabricar uno.
 */

import { validarDocumento } from './documentos'

/** Tope de archivos esperando en la cola. Evita que un arrastre masivo congele la pantalla. */
export const MAX_EN_COLA = 10

export interface ArchivoSoltado {
  name: string
  type: string
  size: number
}

/**
 * Reparte lo que el usuario soltó entre lo que entra a la cola y lo que se rechaza con motivo.
 *
 * `aceptados` son ÍNDICES de `soltados` (no copias), para que quien llama conserve el `File`
 * original sin que esta función lo toque. Cada archivo se valida con `validarDocumento` —la misma
 * regla que aplica el servidor— y, de los válidos, sólo entran los que caben: `yaEnCola` cuenta lo
 * que ya estaba esperando, de modo que el tope vale para la cola entera y no por arrastre.
 */
export function clasificarSoltados(
  soltados: readonly ArchivoSoltado[],
  yaEnCola: number,
): { aceptados: number[]; rechazados: { nombre: string; error: string }[] } {
  const aceptados: number[] = []
  const rechazados: { nombre: string; error: string }[] = []

  soltados.forEach((archivo, i) => {
    const v = validarDocumento(archivo.name, archivo.type, archivo.size)
    if (!v.ok) {
      rechazados.push({ nombre: archivo.name, error: v.error })
      return
    }
    if (yaEnCola + aceptados.length >= MAX_EN_COLA) {
      rechazados.push({ nombre: archivo.name, error: `La cola admite hasta ${MAX_EN_COLA} archivos` })
      return
    }
    aceptados.push(i)
  })

  return { aceptados, rechazados }
}

/** Para no encolar dos veces el mismo archivo soltado. Nombre, tamaño y tipo iguales. */
export function mismoArchivo(a: ArchivoSoltado, b: ArchivoSoltado): boolean {
  return a.name === b.name && a.size === b.size && a.type === b.type
}

export type VistaPrevia = 'imagen' | 'pdf' | 'ninguna'

/**
 * Cómo mostrar un archivo antes de subirlo. HEIC se sube pero NO se previsualiza: los navegadores
 * no lo renderizan en un <img>, y un recuadro roto sería peor que no mostrar nada.
 */
export function vistaPreviaDe(tipoMime: string): VistaPrevia {
  if (tipoMime === 'application/pdf') return 'pdf'
  if (tipoMime === 'image/jpeg' || tipoMime === 'image/png' || tipoMime === 'image/webp') return 'imagen'
  return 'ninguna'
}
