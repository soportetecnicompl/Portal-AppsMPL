/**
 * Las pestañas de Catálogos. Antes eran ocho secciones apiladas en una página larga; ahora se ve una
 * por tema. Este módulo solo decide cuáles pestañas hay y cuál está abierta: qué se LEE y quién lo ve
 * sigue decidiéndolo la página, con las mismas condiciones de siempre.
 */
export type SeccionCatalogos = 'estructura' | 'politicas' | 'plantillas' | 'clima' | 'casos'

export const ETIQUETA_SECCION: Record<SeccionCatalogos, string> = {
  estructura: 'Estructura',
  politicas: 'Políticas y reglas',
  plantillas: 'Plantillas',
  clima: 'Clima',
  casos: 'Casos',
}

const ORDEN: SeccionCatalogos[] = ['estructura', 'politicas', 'plantillas', 'clima', 'casos']

export function esSeccionCatalogos(v: string | undefined): v is SeccionCatalogos {
  return (ORDEN as string[]).includes(v ?? '')
}

/**
 * Las pestañas que existen para esta persona, en orden. Clima y Casos solo aparecen para quien ya veía
 * esas secciones; Estructura, Políticas y Plantillas son para todos los que abren Catálogos.
 */
export function seccionesVisibles(e: { clima: boolean; casos: boolean }): SeccionCatalogos[] {
  return ORDEN.filter(s => (s === 'clima' ? e.clima : s === 'casos' ? e.casos : true))
}

/** La pestaña a abrir: la pedida si existe para esta persona; si no, la primera. */
export function seccionActiva(pedida: string | undefined, visibles: SeccionCatalogos[]): SeccionCatalogos {
  return esSeccionCatalogos(pedida) && visibles.includes(pedida) ? pedida : visibles[0]!
}
