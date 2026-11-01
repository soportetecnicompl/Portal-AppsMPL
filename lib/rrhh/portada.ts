import type { TipoAlcance } from './alcance'
import { puedeVerAnalitica, type RrhhRole } from './permissions'

export const RUTA_ANALITICA = '/portales/rrhh/analitica'
export const RUTA_CATALOGOS = '/portales/rrhh/catalogos'

/**
 * A dónde aterriza cada rol al entrar al portal de RRHH. La raíz `/portales/rrhh` no tiene pantalla
 * propia: redirige con esto. El ROL manda sobre el alcance (admin y analista van al tablero); los
 * demás aterrizan donde ya aterrizaban antes del tablero. Ningún destino es la propia raíz, así que
 * no puede haber bucles.
 */
export function destinoDePortada(role: RrhhRole, alcance: TipoAlcance): string {
  return portadaDe(puedeVerAnalitica(role), alcance)
}

/**
 * La misma regla con el permiso ya resuelto: para los componentes de cliente, que reciben
 * `puedeAnalitica` del layout y no el rol. `destinoDePortada` la usa, así que no hay dos copias.
 */
export function portadaDe(puedeAnalitica: boolean, alcance: TipoAlcance): string {
  if (puedeAnalitica) return RUTA_ANALITICA
  if (alcance === 'todos') return RUTA_CATALOGOS
  if (alcance === 'equipo') return '/portales/rrhh/colaboradores'
  return '/portales/rrhh/inicio'
}
