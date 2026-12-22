import type { EstadoSolicitud } from './estados-solicitud'

/**
 * El recorrido que ve quien pidió algo: los mismos cuatro pasos para todo tipo de solicitud, para
 * que nadie tenga que aprender dónde está la suya según lo que pidió.
 *
 * Módulo PURO. Solo traduce el estado de la base a un paso; no decide quién puede qué (eso es de
 * `puedeAccionar` y de lib/rrhh/permisos-guiado/etapas.ts).
 */
export const PASOS_SOLICITUD = ['Enviada', 'Con tu jefe', 'Con RRHH', 'Lista'] as const

export interface Seguimiento {
  /** Índice en `PASOS_SOLICITUD` donde está la solicitud ahora. */
  paso: number
  /** `true` cuando ya no espera a nadie: aprobada, registrada o rechazada. */
  terminada: boolean
  /** `true` si terminó sin aprobarse. El recorrido se corta: no se pinta como "Lista". */
  rechazada: boolean
}

/**
 * Dónde está una solicitud. Devuelve `null` para las que no tienen recorrido que mostrar: una
 * cancelada ya no va a ninguna parte.
 *
 * - `borrador` → Enviada (todavía no salió de quien la pide).
 * - `pendiente` → Con tu jefe.
 * - `pendiente_rrhh` → Con RRHH (solo los permisos guiados llegan aquí).
 * - `aprobada` y `registrada` → Lista.
 * - `rechazada` → se queda en el paso donde la dejaron, sin llegar a Lista.
 *   La base no guarda en qué etapa se rechazó, así que se marca el paso del jefe: es quien
 *   rechaza en el flujo de una etapa, que es el común.
 */
export function seguimientoDe(estado: EstadoSolicitud): Seguimiento | null {
  switch (estado) {
    case 'borrador':       return { paso: 0, terminada: false, rechazada: false }
    case 'pendiente':      return { paso: 1, terminada: false, rechazada: false }
    case 'pendiente_rrhh': return { paso: 2, terminada: false, rechazada: false }
    case 'aprobada':
    case 'registrada':     return { paso: 3, terminada: true, rechazada: false }
    case 'rechazada':      return { paso: 1, terminada: true, rechazada: true }
    case 'cancelada':      return null
  }
}
