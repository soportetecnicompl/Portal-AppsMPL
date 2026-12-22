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

/**
 * `pendiente_rrhh` y `registrada` son de los permisos guiados (`flujo = 2`, ver
 * lib/rrhh/permisos-guiado/etapas.ts): la segunda etapa de vacaciones y home office, y la salida
 * por trabajo, que es un aviso sin aprobación. Una solicitud de `flujo = 1` nunca pasa por ellos.
 */
export type EstadoSolicitud =
  | 'borrador' | 'pendiente' | 'pendiente_rrhh' | 'aprobada' | 'rechazada' | 'cancelada' | 'registrada'

export const ESTADO_SOLICITUD_META: Record<
  EstadoSolicitud,
  { label: string; color: string; bg: string; dot: string }
> = {
  borrador:       { label: 'Borrador',          color: 'text-ink-60',      bg: 'bg-ink-10',      dot: 'bg-ink-40'      },
  pendiente:      { label: 'Pendiente',         color: 'text-warning-150', bg: 'bg-warning-10',  dot: 'bg-warning-100' },
  pendiente_rrhh: { label: 'Pendiente de RRHH', color: 'text-info-150',    bg: 'bg-info-10',     dot: 'bg-info-100'    },
  aprobada:       { label: 'Aprobada',          color: 'text-success-150', bg: 'bg-success-10',  dot: 'bg-success-150' },
  rechazada:      { label: 'Rechazada',         color: 'text-error-150',   bg: 'bg-error-10',    dot: 'bg-error-100'   },
  cancelada:      { label: 'Cancelada',         color: 'text-ink-40',      bg: 'bg-ink-10',      dot: 'bg-ink-40'      },
  registrada:     { label: 'Registrada',        color: 'text-brand-100',   bg: 'bg-brand-10',    dot: 'bg-brand-60'    },
}

/**
 * Los tipos de ausencia, en el mismo orden del CHECK de `rrhh_ausencias`.
 *
 * Son OCHO. La incapacidad y la falta injustificada las registra RRHH directamente
 * (`origen = 'directa'`) porque no hay nada que aprobar. La diligencia personal y la salida por
 * trabajo son los dos tipos por horas de los permisos guiados (`TIPOS_GUIADOS`, en
 * lib/rrhh/permisos-guiado/etapas.ts); no entran en `TIPOS_SOLICITABLES`. Todas son ausencias
 * reales y el calendario y la planilla las tratan igual.
 */
export const TIPOS_AUSENCIA = [
  'vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office',
  'incapacidad', 'falta_injustificada', 'diligencia_personal', 'salida_trabajo',
] as const

export type TipoAusencia = (typeof TIPOS_AUSENCIA)[number]

/** Los que un colaborador o una jefatura pueden pedir. Subconjunto de `TIPOS_AUSENCIA`. */
export const TIPOS_SOLICITABLES = [
  'vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office',
] as const satisfies readonly TipoAusencia[]

/**
 * El tipo que una solicitud PUEDE llevar.
 *
 * Es más angosto que `TipoAusencia` a propósito: una incapacidad no se solicita, se registra. El
 * compilador ya usó esta distinción una vez —al unificar las etiquetas, intentar mandar un
 * `TipoAusencia` a `crearSolicitud` no compiló— y esa es exactamente la barrera que se busca.
 */
export type TipoSolicitable = (typeof TIPOS_SOLICITABLES)[number]

export const TIPO_AUSENCIA_META: Record<
  TipoAusencia,
  { label: string; corto: string; dot: string; chip: string }
> = {
  vacaciones:          { label: 'Vacaciones',          corto: 'Vac',  dot: 'bg-info-100',    chip: 'bg-info-10 text-info-150'       },
  permiso_con_sueldo:  { label: 'Permiso con sueldo',  corto: 'PCS',  dot: 'bg-success-150', chip: 'bg-success-10 text-success-150' },
  permiso_sin_sueldo:  { label: 'Permiso sin sueldo',  corto: 'PSS',  dot: 'bg-coral-100',   chip: 'bg-coral-10 text-ink-60'        },
  home_office:         { label: 'Home office',         corto: 'HO',   dot: 'bg-brand-60',    chip: 'bg-brand-10 text-brand-100'     },
  incapacidad:         { label: 'Incapacidad',         corto: 'Inc',  dot: 'bg-warning-100', chip: 'bg-warning-10 text-warning-150' },
  falta_injustificada: { label: 'Falta injustificada', corto: 'Falta', dot: 'bg-error-100',  chip: 'bg-error-10 text-error-150'     },
  diligencia_personal: { label: 'Diligencia personal', corto: 'Dil',  dot: 'bg-info-150',   chip: 'bg-info-10 text-info-150'       },
  salida_trabajo:      { label: 'Salida por trabajo',  corto: 'Sal',  dot: 'bg-ink-60',     chip: 'bg-ink-10 text-ink-60'          },
}

/**
 * El tipo que ve un colaborador en la ausencia de OTRA persona.
 *
 * NO existe en la base: el CHECK de `rrhh_ausencias.tipo` sigue teniendo seis valores y por eso
 * esta constante no entra en `TIPOS_AUSENCIA`, que es el espejo de ese CHECK. Es lo que queda
 * después de VELAR el motivo (ver `velarAjenas` en lib/rrhh/calendario.ts): el día se ve, el
 * motivo no.
 *
 * Existe porque el calendario tiene que poder decir "ese día falta gente de tu equipo" sin decir
 * quién está incapacitado ni quién faltó sin justificar. Dos de los seis tipos —'incapacidad' y
 * 'falta_injustificada'— son información que nadie pidió compartir con sus compañeros.
 */
export const TIPO_AUSENCIA_VELADA = 'ausente'

/**
 * Los tipos que NO se muestran a los compañeros: se velan.
 *
 * Son dos de los seis, y la línea entre unos y otros es si el motivo es asunto del equipo o de la
 * persona. Que alguien esté de vacaciones, con permiso o en home office es coordinación: el equipo
 * necesita saberlo y nadie lo considera privado. Que alguien esté incapacitado es un dato de
 * salud, y que faltara sin justificar es materia disciplinaria — ninguno de los dos se publica
 * entre compañeros porque la persona quiso pedir un día libre.
 *
 * Velar los seis (que fue el primer intento) protegía igual pero costaba demasiado: un calendario
 * donde todo dice "Ausente" no deja distinguir la semana en que medio equipo se va de vacaciones,
 * que es exactamente para lo que la pantalla existe.
 *
 * Queda una inferencia que esto NO cierra: en un equipo chico, ver "Ausente" y saber que no es
 * ninguno de los cuatro tipos visibles acota bastante. Es el precio de mostrar el día, y el día es
 * lo que hace falta para coordinarse. Lo que no se publica es la palabra.
 */
export const TIPOS_AUSENCIA_VELADOS = [
  'incapacidad', 'falta_injustificada',
] as const satisfies readonly TipoAusencia[]

/** `true` si el motivo de esta ausencia no se le muestra a los compañeros de la persona. */
export function seVela(tipo: string): boolean {
  return (TIPOS_AUSENCIA_VELADOS as readonly string[]).includes(tipo)
}

const META_VELADA = {
  label: 'Ausente', corto: 'Aus', dot: 'bg-ink-40', chip: 'bg-ink-10 text-ink-60',
} as const

/**
 * La meta de un tipo que llega como texto de la base.
 *
 * Un tipo desconocido NO desaparece: se muestra tal cual, en gris. El CHECK de la tabla puede
 * crecer antes que este archivo, y una ausencia invisible en el calendario se lee como un día en
 * que no falta nadie — el error exacto que esta pantalla existe para evitar.
 */
export function metaTipoAusencia(tipo: string): (typeof TIPO_AUSENCIA_META)[TipoAusencia] {
  if (tipo === TIPO_AUSENCIA_VELADA) return META_VELADA
  return TIPO_AUSENCIA_META[tipo as TipoAusencia]
    ?? { label: tipo, corto: tipo.slice(0, 5), dot: 'bg-ink-40', chip: 'bg-ink-10 text-ink-60' }
}

const TRANSICIONES: Record<EstadoSolicitud, EstadoSolicitud[]> = {
  borrador:  ['pendiente', 'cancelada'],
  // `pendiente_rrhh` es la salida de la primera etapa en los permisos guiados; quién puede tomar
  // cada salida según el tipo y el flujo lo decide lib/rrhh/permisos-guiado/etapas.ts.
  pendiente: ['pendiente_rrhh', 'aprobada', 'rechazada', 'cancelada'],
  pendiente_rrhh: ['aprobada', 'rechazada', 'cancelada'],
  // Una salida por trabajo es un aviso: solo se cancela (la regla de quién y cuándo, en etapas.ts).
  registrada: ['cancelada'],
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
  /** La persona a quien corresponde la solicitud, para reconocer la propia aunque la haya capturado otro. */
  employee_id?: string
}

/** Lo mínimo que hace falta saber de quien actúa. */
export interface ActorSolicitud {
  email: string
  canApprove: boolean
  canEdit: boolean
  /** El colaborador que ES quien actúa (el vínculo por correo), si lo hay. */
  employeeId?: string | null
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
  // Este es el camino de UNA etapa y no conoce el flujo. Los estados de los permisos guiados se
  // deciden en lib/rrhh/permisos-guiado/etapas.ts; sin este corte, la acción vieja dejaría a una
  // jefatura aprobar una pendiente de RRHH saltándose la segunda etapa. El flujo 1 nunca está acá.
  if (solicitud.estado === 'pendiente_rrhh' || solicitud.estado === 'registrada') {
    return { ok: false, error: 'Esta solicitud se resuelve por etapas.' }
  }

  if (!transicionesValidas(solicitud.estado).includes(siguiente)) {
    return {
      ok: false,
      error: `Una solicitud en estado "${ESTADO_SOLICITUD_META[solicitud.estado].label}" ` +
        `no puede pasar a "${ESTADO_SOLICITUD_META[siguiente].label}".`,
    }
  }

  // Propia es la que pidió uno mismo O la que se pidió POR uno mismo: RRHH captura vacaciones de una
  // jefatura con permiso de aprobar y, comparando solo el correo del solicitante, esa jefatura se
  // aprobaba la suya.
  const esPropia = norm(solicitud.solicitante_email) === norm(actor.email) ||
    (!!solicitud.employee_id && !!actor.employeeId && solicitud.employee_id === actor.employeeId)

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
