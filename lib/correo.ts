import 'server-only'
import { Resend } from 'resend'
import { motivoDeResend, type MotivoFalloCorreo } from './motivos-correo'

/**
 * Único punto del portal que manda correo. Hoy lo usa el correo de bienvenida
 * de `portal-admin`; cualquier otro aviso por correo debería entrar por aquí.
 *
 * A diferencia de `lib/it-manager/notificaciones.ts`, esto NO es best-effort: el
 * envío es la acción que el administrador pidió, así que un fallo se devuelve
 * para que la UI lo muestre en vez de tragárselo en un console.error.
 */

export interface Correo {
  to: string
  subject: string
  html: string
  text: string
}

interface ConfigCorreo {
  apiKey: string
  remitente: string
}

/**
 * Comprueba las dos variables que el envío necesita. Separada de `enviarCorreo`
 * para poder probarla sin red, y devuelve el nombre de la variable que falta
 * porque el mensaje termina en pantalla de un administrador, no en un log.
 */
export function validarConfigCorreo(
  env: { RESEND_API_KEY?: string; CORREO_REMITENTE?: string },
): ConfigCorreo | { error: string } {
  const apiKey = env.RESEND_API_KEY?.trim()
  const remitente = env.CORREO_REMITENTE?.trim()

  if (!apiKey) return { error: 'Falta configurar RESEND_API_KEY en el entorno' }
  if (!remitente) return { error: 'Falta configurar CORREO_REMITENTE en el entorno' }

  return { apiKey, remitente }
}

/**
 * `motivo` es una etiqueta de un vocabulario cerrado (ver `lib/motivos-correo.ts`), pensada para
 * poder CONTAR por qué fallan los envíos sin imprimir `error`, que puede traer la dirección de
 * destino. Quien muestra el error en pantalla sigue usando `error`; quien cuenta usa `motivo`.
 */
export async function enviarCorreo(
  correo: Correo,
): Promise<{ error: string; motivo?: MotivoFalloCorreo } | { success: true }> {
  // Las variables se nombran una por una y no se pasa `process.env` entero: es lo
  // que Next necesita para inlinearlas en el bundle del servidor.
  const config = validarConfigCorreo({
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    CORREO_REMITENTE: process.env.CORREO_REMITENTE,
  })
  if ('error' in config) return { ...config, motivo: 'configuracion' }

  try {
    const { error } = await new Resend(config.apiKey).emails.send({
      from: config.remitente,
      to: correo.to,
      subject: correo.subject,
      html: correo.html,
      text: correo.text,
    })
    // Resend no lanza en un rechazo de la API: devuelve el error en el cuerpo.
    if (error) {
      return { error: `Resend rechazó el envío: ${error.message}`, motivo: motivoDeResend(error.name) }
    }
    return { success: true }
  } catch (e) {
    console.error('[correo] no se pudo enviar', e)
    return { error: 'No se pudo contactar al servicio de correo', motivo: 'red' }
  }
}
