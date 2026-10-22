// Quién puede modificar qué, y cuándo hace falta justificarlo.
//
// Módulo PURO: sin Supabase, sin guard. Las acciones traen el estado y quién pregunta; acá está
// la decisión, que es lo que tiene que poder probarse sin una base.
//
// ── La regla, y de dónde sale ──
// Es una decisión del negocio, tomada explícitamente y no derivada del código:
//
//   Mientras está PENDIENTE (o REPORTADA), la persona edita lo suyo. Todavía no comprometió nada.
//   Una vez APROBADA (o REGISTRADA), sólo RRHH la corrige, y tiene que decir por qué.
//
// El corte está donde está porque ahí es donde la fila deja de ser un pedido y pasa a ser un hecho
// de planilla: aprobar una solicitud MATERIALIZA días en `rrhh_ausencias` y descuenta saldo;
// confirmar una incapacidad hace lo mismo. Editar después de ese punto mueve días que la planilla
// ya cuenta, y eso no puede pasar sin dejar quién y por qué — sin ese rastro, un rango cambiado se
// ve exactamente igual que uno bien capturado desde el principio.
//
// ── Lo que este módulo NO decide ──
// Si la fila está dentro del alcance de quien pregunta. Eso lo comprueba `alcanzaA` en la acción,
// antes de llegar acá: son dos preguntas distintas (a QUIÉN alcanzo vs. QUÉ puedo hacerle) y
// mezclarlas dejaría que un cambio en una moviera la otra sin querer.

import type { EstadoSolicitud } from './estados-solicitud'
import type { EstadoIncapacidad } from './incapacidades'

/** Lo que la acción sabe de quien pide editar. */
export interface QuienEdita {
  /** La fila es de esta misma persona: su solicitud, su incapacidad. */
  esPropia: boolean
  /** Tiene el permiso de escritura de RRHH. */
  canEdit: boolean
}

export type PermisoEdicion =
  | { ok: true; requiereJustificacion: boolean }
  | { ok: false; motivo: MotivoNoEditable; explicacion: string }

export type MotivoNoEditable =
  /** La fila terminó su ciclo: rechazada, cancelada, anulada. Ya no se corrige, se rehace. */
  | 'terminal'
  /** Está pendiente y es de otra persona, y quien pregunta no es RRHH. */
  | 'ajena'
  /** Ya se comprometió (aprobada / registrada) y quien pregunta no es RRHH. */
  | 'requiere_rrhh'
  /** Ya hay una boleta adjunta: reemplazarla es cosa de RRHH. */
  | 'boleta_ya_adjunta'
  /** Está en un estado de los permisos guiados (pendiente de RRHH, registrada): no se edita. */
  | 'por_etapas'

const NO_EDITABLE: Record<MotivoNoEditable, string> = {
  terminal:
    'Ese registro ya cerró su ciclo y no se modifica. Si hace falta otro, se crea uno nuevo: ' +
    'corregir lo cerrado borraría el rastro de lo que sí pasó.',
  ajena:
    'Esa solicitud es de otra persona. Sólo quien la pidió puede cambiarla mientras esté pendiente.',
  requiere_rrhh:
    'Ya fue aprobada, así que sus días están en la planilla. A partir de acá sólo Recursos Humanos ' +
    'la corrige, y tiene que dejar el motivo.',
  boleta_ya_adjunta:
    'Esta incapacidad ya tiene su boleta adjunta. Si la que está no corresponde, decilo en los ' +
    'comentarios y Recursos Humanos la reemplaza.',
  por_etapas:
    'Esta solicitud sigue la aprobación por etapas y no se edita: si hace falta cambiarla, ' +
    'cancélala y pide una nueva.',
}

const no = (motivo: MotivoNoEditable): PermisoEdicion =>
  ({ ok: false, motivo, explicacion: NO_EDITABLE[motivo] })

/**
 * ¿Se puede editar esta solicitud de vacaciones o permiso?
 *
 * `requiereJustificacion` es la diferencia que importa: editar una pendiente es cambiar de opinión
 * y no le debe explicación a nadie; editar una aprobada mueve días ya materializados y sí.
 *
 * El estado 'borrador' se trata como pendiente: tampoco comprometió nada.
 */
export function puedeEditarSolicitud(
  estado: EstadoSolicitud,
  quien: QuienEdita,
): PermisoEdicion {
  switch (estado) {
    case 'borrador':
    case 'pendiente':
      if (quien.esPropia || quien.canEdit) return { ok: true, requiereJustificacion: false }
      return no('ajena')
    case 'aprobada':
      // Ni siquiera el dueño: sus días ya están en `rrhh_ausencias` y su saldo ya se descontó.
      if (quien.canEdit) return { ok: true, requiereJustificacion: true }
      return no('requiere_rrhh')
    case 'rechazada':
    case 'cancelada':
      return no('terminal')
    case 'pendiente_rrhh':
    case 'registrada':
      // Editar una pendiente de RRHH cambiaría lo que el jefe ya aprobó, y una salida registrada
      // es por horas (esta edición es de días completos). Ni RRHH: se cancela y se pide de nuevo.
      return no('por_etapas')
  }
}

/**
 * ¿Se puede editar esta incapacidad?
 *
 * Mismo corte que las solicitudes, en el punto equivalente: 'reportada' todavía no materializó
 * días (por eso existe ese estado), 'registrada' sí.
 */
export function puedeEditarIncapacidad(
  estado: EstadoIncapacidad,
  quien: QuienEdita,
): PermisoEdicion {
  switch (estado) {
    case 'reportada':
      if (quien.esPropia || quien.canEdit) return { ok: true, requiereJustificacion: false }
      return no('ajena')
    case 'registrada':
      if (quien.canEdit) return { ok: true, requiereJustificacion: true }
      return no('requiere_rrhh')
    case 'anulada':
      return no('terminal')
  }
}

/**
 * ¿Se le puede adjuntar la boleta a esta incapacidad?
 *
 * ── Por qué NO es la misma regla que editarla ──
 * Adjuntar la boleta no mueve un solo día ni cambia una fecha: agrega la EVIDENCIA de algo que ya
 * está registrado. Por eso quien la reportó puede adjuntarla incluso después de que RRHH la
 * confirme, cuando editarla ya no puede — es exactamente el caso real, porque la boleta suele
 * llegar escaneada días después de que la persona avisó por teléfono.
 *
 * Tampoco pide justificación nunca: nadie tiene que explicar por qué está adjuntando el papel que
 * respalda su propia incapacidad.
 *
 * ── Reemplazar es otra cosa ──
 * Si ya hay una boleta, subir otra dejaría la primera colgando sin que nadie la vea. Eso lo hace
 * sólo RRHH, que además puede borrar la vieja. Para quien reportó, una boleta ya adjunta es el
 * final del camino: si está mal, lo dice en el hilo de comentarios.
 */
export function puedeAdjuntarBoleta(
  estado: EstadoIncapacidad,
  quien: QuienEdita & { yaTieneBoleta: boolean },
): PermisoEdicion {
  if (estado === 'anulada') return no('terminal')
  if (quien.canEdit) return { ok: true, requiereJustificacion: false }
  if (!quien.esPropia) return no('ajena')
  if (quien.yaTieneBoleta) return no('boleta_ya_adjunta')
  return { ok: true, requiereJustificacion: false }
}

// ── Comentarios ─────────────────────────────────────────────────────────────────

/**
 * Tope de un comentario.
 *
 * No es una restricción de la base —la columna es `text`— sino de la pantalla: un hilo donde
 * alguien pega tres páginas deja de ser legible, y el lugar de un documento largo es el
 * expediente, que tiene control de acceso propio. El número es generoso a propósito: alcanza para
 * explicar una decisión completa.
 */
export const LIMITE_COMENTARIO = 2000

export type ValidacionComentario =
  | { ok: true; texto: string }
  | { ok: false; error: string }

/**
 * Valida y NORMALIZA un comentario. Devuelve el texto ya recortado para que la acción guarde
 * exactamente lo que se validó — devolver sólo `ok` invita a que quien llama guarde el original
 * sin recortar, y entonces la validación y lo guardado dejan de ser lo mismo.
 */
export function validarComentario(texto: string): ValidacionComentario {
  const limpio = texto.trim()
  if (!limpio) {
    return { ok: false, error: 'El comentario está vacío' }
  }
  if (limpio.length > LIMITE_COMENTARIO) {
    return {
      ok: false,
      error: `El comentario tiene ${limpio.length} caracteres y el máximo son ` +
        `${LIMITE_COMENTARIO}. Si hace falta más, subilo como documento al expediente.`,
    }
  }
  return { ok: true, texto: limpio }
}
