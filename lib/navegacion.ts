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
  nueva: 'Nueva solicitud',
  admin: 'Administración',
  usuarios: 'Usuarios',
  roles: 'Roles',
  soporte: 'Soporte',
  colaboradores: 'Colaboradores',
  organigrama: 'Organigrama',
  vacaciones: 'Vacaciones',
  carga: 'Carga inicial',
  calendario: 'Calendario',
  'mis-vacaciones': 'Vacaciones y Permisos',
  procesos: 'Altas y bajas',
  incapacidades: 'Incapacidades',
  desempeno: 'Desempeño',
  responder: 'Responder encuesta',
  pulse: 'Pulse',
  'mis-tramites': 'Mis trámites',
  tramites: 'Trámites',
  firmas: 'Firmas',
  casos: 'Casos',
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
  let ultimoSegmentoProdujoMiga = false
  for (const seg of segmentos) {
    acumulado += `/${seg}`
    const label = nombrarSegmento(seg)
    ultimoSegmentoProdujoMiga = label !== null
    if (label) migas.push({ label, href: acumulado })
  }
  // La pantalla actual no se enlaza a sí misma, pero solo cuando el último
  // segmento de la ruta fue el que generó esa miga. Si se omitió (p. ej. un
  // uuid), la última miga sigue siendo un nivel de navegación real — no la
  // pantalla actual — y debe conservar su enlace.
  if (migas.length > 0 && ultimoSegmentoProdujoMiga) delete migas[migas.length - 1].href
  return migas
}
