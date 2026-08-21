/**
 * Máquina de estados de las solicitudes de vacaciones y permisos.
 *
 * Módulo PURO, modelado como `lib/reclamos/estados.ts`: las transiciones son datos y las reglas
 * son funciones sin IO, así que todas se pueden probar.
 *
 * Una sola máquina para los cuatro tipos de solicitud —vacaciones, permiso con y sin sueldo,
 * home office— porque el flujo de aprobación es el mismo. Una máquina por tipo multiplicaría el
 * lugar donde se puede equivocar sin agregar nada.
 */

export type EstadoSolicitud = 'borrador' | 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada'

export const ESTADO_SOLICITUD_META: Record<
  EstadoSolicitud,
  { label: string; color: string; bg: string; dot: string }
> = {
  borrador:  { label: 'Borrador',  color: 'text-ink-60',      bg: 'bg-ink-10',      dot: 'bg-ink-40'      },
  pendiente: { label: 'Pendiente', color: 'text-warning-150', bg: 'bg-warning-10',  dot: 'bg-warning-100' },
  aprobada:  { label: 'Aprobada',  color: 'text-success-150', bg: 'bg-success-10',  dot: 'bg-success-150' },
  rechazada: { label: 'Rechazada', color: 'text-error-150',   bg: 'bg-error-10',    dot: 'bg-error-100'   },
  cancelada: { label: 'Cancelada', color: 'text-ink-40',      bg: 'bg-ink-10',      dot: 'bg-ink-40'      },
}

const TRANSICIONES: Record<EstadoSolicitud, EstadoSolicitud[]> = {
  borrador:  ['pendiente', 'cancelada'],
  pendiente: ['aprobada', 'rechazada', 'cancelada'],
  // Una aprobada ya materializó ausencias, así que solo se puede cancelar — y cancelarla obliga a
  // revertirlas. No se puede "des-aprobar" a rechazada: sería el mismo efecto con otro nombre y
  // dejaría la bitácora diciendo algo que no pasó.
  aprobada:  ['cancelada'],
  rechazada: [],
  cancelada: [],
}

export function transicionesValidas(actual: EstadoSolicitud): EstadoSolicitud[] {
  return [...TRANSICIONES[actual]]
}

export function esTerminal(estado: EstadoSolicitud): boolean {
  return TRANSICIONES[estado].length === 0
}

/** Lo mínimo que hace falta saber de la solicitud para decidir. */
export interface SolicitudParaDecidir {
  estado: EstadoSolicitud
  solicitante_email: string
}

/** Lo mínimo que hace falta saber de quien actúa. */
export interface ActorSolicitud {
  email: string
  canApprove: boolean
  canEdit: boolean
}

type Decision = { ok: true } | { ok: false; error: string }

const norm = (email: string) => email.trim().toLowerCase()

/**
 * ¿Puede este actor llevar la solicitud a ese estado?
 *
 * Reúne las tres clases de regla en un solo lugar, para que no haya que buscarlas repartidas por
 * las acciones: qué transición existe, qué permiso hace falta, y quién es el solicitante.
 */
export function puedeAccionar(
  solicitud: SolicitudParaDecidir,
  siguiente: EstadoSolicitud,
  actor: ActorSolicitud,
): Decision {
  if (!transicionesValidas(solicitud.estado).includes(siguiente)) {
    return {
      ok: false,
      error: `Una solicitud en estado "${ESTADO_SOLICITUD_META[solicitud.estado].label}" ` +
        `no puede pasar a "${ESTADO_SOLICITUD_META[siguiente].label}".`,
    }
  }

  const esPropia = norm(solicitud.solicitante_email) === norm(actor.email)

  if (siguiente === 'aprobada' || siguiente === 'rechazada') {
    /**
     * LA REGLA QUE NINGÚN PERMISO PUEDE SALTARSE.
     *
     * Nadie resuelve su propia solicitud, ni un administrador con todos los permisos. No es una
     * cuestión de permisos —un permiso se puede otorgar— sino de control interno. Va ANTES del
     * chequeo de canApprove a propósito: el mensaje tiene que explicar el motivo real, no
     * mandar a alguien a pedir un permiso que no lo va a habilitar.
     */
    if (esPropia) {
      return {
        ok: false,
        error: 'No podés resolver tu propia solicitud. Tiene que aprobarla o rechazarla otra ' +
          'persona, incluso si tenés permiso para aprobar.',
      }
    }
    if (!actor.canApprove) {
      return { ok: false, error: 'No tenés permiso para aprobar ni rechazar solicitudes.' }
    }
    return { ok: true }
  }

  if (siguiente === 'cancelada') {
    // Una aprobada ya materializó ausencias que la planilla podría estar leyendo: revertirlas es
    // una operación de quien aprueba, no del solicitante.
    if (solicitud.estado === 'aprobada') {
      return actor.canApprove
        ? { ok: true }
        : { ok: false, error: 'Una solicitud ya aprobada solo la puede cancelar quien aprueba.' }
    }
    if (esPropia || actor.canApprove) return { ok: true }
    return { ok: false, error: 'Solo el solicitante o quien aprueba pueden cancelar la solicitud.' }
  }

  if (siguiente === 'pendiente') {
    // Enviar el borrador es del solicitante. Quien administra puede hacerlo por él —es el caso de
    // RRHH capturando por alguien sin cuenta— pero necesita canEdit.
    if (esPropia || actor.canEdit) return { ok: true }
    return { ok: false, error: 'Solo el solicitante puede enviar su propia solicitud.' }
  }

  return { ok: false, error: 'Transición no contemplada.' }
}
