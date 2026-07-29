import { portales, GRUPO_SEGUROS } from './portales'

export interface Miga {
  label: string
  /** Ausente en la última miga: la pantalla actual no se enlaza a sí misma. */
  href?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Segmentos que no vienen del catálogo de portales y necesitan nombre propio. */
const NOMBRES: Record<string, string> = {
  portales: 'Portales',
  seguros: GRUPO_SEGUROS.nombre,
  nuevo: 'Nuevo',
  admin: 'Administración',
  usuarios: 'Usuarios',
  roles: 'Roles',
  soporte: 'Soporte',
}

/** Nombre legible de un segmento, o null si no debe mostrarse. */
function nombrarSegmento(seg: string): string | null {
  if (UUID.test(seg)) return null
  const delCatalogo = portales.find(p => p.id === seg)
  if (delCatalogo) return delCatalogo.nombre
  return NOMBRES[seg] ?? null
}

/**
 * Traduce una ruta a las migas del header. Deriva los nombres del catálogo de
 * portales, así que un módulo nuevo aparece sin tocar este archivo.
 */
export function rutaAMigaja(pathname: string): Miga[] {
  const segmentos = pathname.split('/').filter(Boolean)
  if (segmentos[0] !== 'portales') return []

  const migas: Miga[] = []
  let acumulado = ''
  for (const seg of segmentos) {
    acumulado += `/${seg}`
    const label = nombrarSegmento(seg)
    if (label) migas.push({ label, href: acumulado })
  }
  // La pantalla actual no se enlaza a sí misma
  if (migas.length > 0) delete migas[migas.length - 1].href
  return migas
}
