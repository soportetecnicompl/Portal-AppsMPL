'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA } from './alcance'
import { requireRrhhPerms } from './guard'
import { validarComentario } from './edicion'
import { getIncapacidad } from './incapacidades-server'
import { getSolicitud } from './solicitudes'
import { getTramite } from './tramites/tramites-server'

const revalidar = () => revalidatePath('/portales/rrhh', 'layout')

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Comentar una solicitud o una incapacidad.
 *
 * ── Quién puede ──
 * Cualquiera cuyo ALCANCE llegue a la persona de la fila. No hace falta un permiso de escritura:
 * comentar no cambia el estado de nada, y el sentido de la conversación es justamente que la
 * jefatura pregunte —que no tiene `can_edit`— y que el colaborador conteste —que tampoco—.
 *
 * El alcance sí es indispensable, y es el ÚNICO control acá: sin él, un colaborador podría
 * escribir en el hilo de la solicitud de cualquier otra persona pasando un id a la server action.
 *
 * ── Por qué se resuelve la fila antes de insertar ──
 * Para poder comprobar el alcance hace falta saber de quién es, y eso sólo lo dice la fila. Un
 * insert directo con el id que mandó el navegador no tendría contra qué comparar.
 */
export async function comentarSolicitud(
  solicitudId: string,
  texto: string,
): Promise<Resultado<{ id: string }>> {
  const { email, alcance, ambito } = await requireRrhhPerms()

  const v = validarComentario(texto)
  if (!v.ok) return v

  // `getSolicitud` YA aplica el alcance en la consulta, así que una solicitud fuera de alcance no
  // sale de la base: devuelve null, igual que una que no existe. Distinguir los dos casos filtraría
  // información —confirmaría que esa solicitud existe— y no cambiaría lo que se puede hacer.
  const solicitud = await getSolicitud(ambito, alcance, solicitudId)
  if (!solicitud) return { ok: false, error: 'Esa solicitud no existe o está fuera de tu alcance' }

  return insertar({ solicitud_id: solicitudId }, email, v.texto)
}

export async function comentarIncapacidad(
  incapacidadId: string,
  texto: string,
): Promise<Resultado<{ id: string }>> {
  const { email, alcance, ambito } = await requireRrhhPerms()

  const v = validarComentario(texto)
  if (!v.ok) return v

  // `getIncapacidad` NO recibe alcance —lee por id— así que acá sí hay que comprobarlo en memoria.
  // Es la asimetría entre las dos consultas, no un descuido: se anota para que nadie la "unifique"
  // quitando este `alcanzaA`.
  const caso = await getIncapacidad(ambito, incapacidadId)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Esa incapacidad está fuera de tu alcance' }
  }

  return insertar({ incapacidad_id: incapacidadId }, email, v.texto)
}

async function insertar(
  dueno: { solicitud_id: string } | { incapacidad_id: string },
  email: string,
  texto: string,
): Promise<Resultado<{ id: string }>> {
  const { data, error } = await getSupabase()
    .from('rrhh_comentarios')
    .insert({ ...dueno, autor_email: email, texto })
    .select('id')
    .maybeSingle()

  if (error || !data) {
    return { ok: false, error: `No se pudo guardar el comentario: ${error?.message ?? 'sin datos'}` }
  }
  revalidar()
  return { ok: true, id: (data as { id: string }).id }
}

/**
 * Borrar un comentario propio.
 *
 * Sólo el AUTOR, y ni siquiera RRHH: un hilo donde quien administra puede borrar lo que otro
 * escribió deja de servir como registro de la conversación — que es para lo que existe. Quien se
 * arrepiente de lo que escribió lo borra; lo que no se puede es borrar lo que dijo otro.
 *
 * `can_delete` no aparece por ninguna parte a propósito: no es un permiso sobre datos del
 * expediente, es la voz de una persona.
 */
export async function borrarComentario(id: string): Promise<Resultado> {
  const { email, ambito } = await requireRrhhPerms()

  const { data, error: errorLectura } = await getSupabase()
    .from('rrhh_comentarios')
    .select('id,autor_email,tramite_id')
    .eq('id', id)
    .maybeSingle()

  if (errorLectura) return { ok: false, error: `No se pudo leer el comentario: ${errorLectura.message}` }
  const fila = data as { autor_email: string; tramite_id?: string | null } | null
  if (!fila) return { ok: true } // Ya no está: borrar dos veces no es un error.
  if (fila.autor_email !== email) {
    return { ok: false, error: 'Sólo quien escribió un comentario puede borrarlo' }
  }

  // En un trámite, solo mientras está pendiente: uno resuelto es un registro y su hilo, también.
  // Solicitudes e incapacidades no cambian.
  // `rrhh_tramites` es tabla de tenant: se lee con ámbito (`getTramite`). Fuera de la vista actual no
  // se puede comprobar el estado, así que tampoco se borra.
  if (fila.tramite_id) {
    const tramite = await getTramite(ambito, fila.tramite_id)
    if (!tramite) {
      return { ok: false, error: 'Ese trámite no está en la vista actual: elige su empresa en la franja de arriba' }
    }
    if (tramite.estado !== 'pendiente') {
      return { ok: false, error: 'Un trámite resuelto es un registro: sus comentarios no se borran' }
    }
  }

  const { error } = await getSupabase().from('rrhh_comentarios').delete().eq('id', id)
  if (error) return { ok: false, error: `No se pudo borrar el comentario: ${error.message}` }

  revalidar()
  return { ok: true }
}
