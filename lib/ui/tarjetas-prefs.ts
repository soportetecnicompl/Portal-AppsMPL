// Preferencias de una rejilla de tarjetas: orientación y tamaño.
//
// Módulo PURO (sin React ni DOM): lo que importa es qué se guarda y cómo se lee de vuelta, y eso es
// lo que tiene tests. El componente cliente que lo usa (`RejillaAjustable`) solo conecta esto con
// localStorage.
//
// Lo guardado viene del navegador, o sea de afuera: `leerPrefs` no se fía de nada. Texto roto,
// valores viejos o de otra versión caen al valor por defecto campo por campo, así una preferencia
// inválida no tumba la pantalla ni deshace la otra mitad.

export type Orientacion = 'vertical' | 'horizontal'
export type Tamano = 'compacto' | 'normal' | 'grande'

export interface PrefsTarjetas {
  orientacion: Orientacion
  tamano: Tamano
}

export const PREFS_POR_DEFECTO: PrefsTarjetas = { orientacion: 'vertical', tamano: 'normal' }

export const ORIENTACIONES: readonly Orientacion[] = ['vertical', 'horizontal']
export const TAMANOS: readonly Tamano[] = ['compacto', 'normal', 'grande']

/**
 * Columnas de la rejilla por tamaño. Cadenas literales completas (no armadas con plantillas) para
 * que Tailwind las vea al compilar.
 */
export const COLUMNAS: Record<Tamano, string> = {
  compacto: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
  normal: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  grande: 'grid-cols-1 lg:grid-cols-2',
}

export function leerPrefs(crudo: string | null | undefined): PrefsTarjetas {
  if (!crudo) return { ...PREFS_POR_DEFECTO }
  let valor: unknown
  try {
    valor = JSON.parse(crudo)
  } catch {
    return { ...PREFS_POR_DEFECTO }
  }
  if (!valor || typeof valor !== 'object') return { ...PREFS_POR_DEFECTO }
  const { orientacion, tamano } = valor as Record<string, unknown>
  return {
    orientacion: ORIENTACIONES.find(o => o === orientacion) ?? PREFS_POR_DEFECTO.orientacion,
    tamano: TAMANOS.find(t => t === tamano) ?? PREFS_POR_DEFECTO.tamano,
  }
}

export function serializarPrefs(prefs: PrefsTarjetas): string {
  return JSON.stringify({ orientacion: prefs.orientacion, tamano: prefs.tamano })
}
