'use server'
import { revalidatePath } from 'next/cache'
import { fechaEnHonduras } from '@/lib/fechas'
import { ErrorRrhh, miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getRondasPendientes, registrarRespuesta } from './pulse-server'
import { barajar, envioPulseSchema, validarEnvio } from './respuesta'

/**
 * Responder una encuesta Pulse.
 *
 * ── Ningún permiso habilita esto ──
 * Lo habilita SER un colaborador activo en el destino de una ronda abierta, resuelto contra el
 * padrón por el correo de la sesión. El rol no importa: una jefatura o una analista también son
 * colaboradoras y responden igual. Lo que no se puede es responder POR otra persona: el id no viene
 * de la entrada.
 *
 * ── Tres barreras, en este orden ──
 * 1. `getRondasPendientes`: la ronda tiene que estar entre las de esta persona hoy (abierta, en
 *    fechas, en su destino, sin responder). Cubre otro grupo, otra empresa, cerrada y segunda vez.
 * 2. `validarEnvio`: obligatorias, rangos, contacto solo si se ofrece.
 * 3. La función SQL vuelve a comprobar todo en la misma transacción que escribe. Dos pestañas que
 *    envían a la vez pasan la barrera 1 las dos; la segunda choca con la llave de la participación.
 *
 * Este archivo solo exporta la acción: cualquier helper vive en pulse-server.ts o respuesta.ts.
 * Tampoco registra nada en consola: ni las respuestas ni la persona.
 */

const MENSAJES_DEL_ESQUEMA = /^(La encuesta no es válida|Un comentario no puede|El mensaje no puede|Demasiadas respuestas)/

export async function responderPulse(entrada: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  let email: string
  let ambito: Awaited<ReturnType<typeof requireRrhhPerms>>['ambito']
  try {
    ;({ email, ambito } = await requireRrhhPerms())
  } catch (e) {
    // Solo los errores del guard se traducen; cualquier otro (base en pausa, red) se relanza
    // para no disfrazarlo de falta de acceso.
    if (!(e instanceof ErrorRrhh)) throw e
    switch (e.motivo) {
      case 'sin_vinculo':
        return { ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' }
      case 'no_autenticado':
      case 'sin_acceso':
        return { ok: false, error: 'No tienes acceso para responder esta encuesta' }
      case 'padron_excedido':
      case 'sin_empresas':
        return { ok: false, error: 'No se pudo comprobar tu acceso, inténtalo de nuevo' }
      default: {
        const _exhaustivo: never = e.motivo
        return _exhaustivo
      }
    }
  }

  const employeeId = await miColaboradorId(email)
  if (!employeeId) return { ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' }

  const parseado = envioPulseSchema.safeParse(entrada)
  if (!parseado.success) {
    // Solo se muestran los mensajes escritos en esquema; los de zod por defecto (en inglés) no.
    const msg = parseado.error.issues[0]?.message ?? ''
    return { ok: false, error: MENSAJES_DEL_ESQUEMA.test(msg) ? msg : 'La respuesta no es válida' }
  }
  const envio = parseado.data

  const pendientes = await getRondasPendientes(ambito, employeeId, fechaEnHonduras())
  const ronda = pendientes.find(p => p.ronda.id === envio.rondaId)
  if (!ronda) {
    return { ok: false, error: 'Esta encuesta no está disponible: ya la respondiste, se cerró o no es para tu grupo' }
  }

  const validado = validarEnvio(ronda.preguntas, envio)
  if (!validado.ok) return validado

  const r = await registrarRespuesta({
    rondaId: envio.rondaId,
    employeeId,
    filas: barajar(validado.filas),
    contacto: validado.contacto,
  })
  if (!r.ok) return r

  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true }
}
