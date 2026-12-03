/**
 * Por qué falló el envío de un correo, en un vocabulario CERRADO y sin datos de nadie.
 *
 * ── Para qué existe ──
 * El log del cron diario de avisos dice cuántos envíos fallaron (`envio=1`) pero no por qué, y el
 * texto de error de Resend no se puede imprimir: `error.message` puede traer la dirección de
 * destino, y los logs de Vercel quedan fuera del control de acceso del portal (ver
 * `lib/rrhh/registro-avisos.ts`). Acá el motivo es una de estas etiquetas fijas, derivada del NOMBRE
 * del error de Resend —un código de su API, nunca un texto libre— o de dónde falló el envío.
 *
 * Es un módulo aparte, sin `server-only`, para que lo importen `lib/correo.ts` (que produce el
 * motivo) y `lib/rrhh/registro-avisos.ts` (que lo cuenta) sin que el segundo arrastre al primero.
 */

export const MOTIVOS_FALLO_CORREO = [
  // Falta `RESEND_API_KEY` o `CORREO_REMITENTE` en el entorno.
  'configuracion',
  // Resend no acepta la llave: falta, no es válida o no tiene permiso para enviar.
  'credencial',
  // El remitente (`CORREO_REMITENTE`) no es válido o su dominio no está verificado.
  'remitente',
  // Resend rechazó los DATOS del envío: una dirección de destino inválida cae acá.
  'solicitud-invalida',
  // Demasiados envíos por segundo.
  'limite-de-tasa',
  // Se agotó la cuota diaria o mensual del plan.
  'cuota',
  // Falló Resend por su lado.
  'servicio-de-correo',
  // Otro rechazo de la API que no tiene su propia etiqueta.
  'otro-rechazo',
  // No se pudo contactar a Resend: una excepción de red, no una respuesta de la API.
  'red',
  // No se supo por qué (un error sin código).
  'desconocido',
] as const

export type MotivoFalloCorreo = (typeof MOTIVOS_FALLO_CORREO)[number]

/**
 * El motivo a partir del nombre del error de Resend (`error.name`), que es un código de su API
 * (`rate_limit_exceeded`, `invalid_from_address`, …) y no un texto con datos.
 *
 * Todo lo que no se reconoce cae en `otro-rechazo`, y la ausencia de nombre en `desconocido`: nunca
 * se devuelve el nombre crudo, así que un código nuevo de Resend no puede colar texto al log.
 */
export function motivoDeResend(nombre: string | undefined): MotivoFalloCorreo {
  switch (nombre) {
    case 'missing_api_key':
    case 'invalid_api_key':
    case 'restricted_api_key':
    case 'invalid_access':
      return 'credencial'
    case 'invalid_from_address':
      return 'remitente'
    case 'validation_error':
    case 'invalid_parameter':
    case 'missing_required_field':
    case 'invalid_attachment':
      return 'solicitud-invalida'
    case 'rate_limit_exceeded':
      return 'limite-de-tasa'
    case 'daily_quota_exceeded':
    case 'monthly_quota_exceeded':
      return 'cuota'
    case 'application_error':
    case 'internal_server_error':
      return 'servicio-de-correo'
    case undefined:
    case '':
      return 'desconocido'
    default:
      return 'otro-rechazo'
  }
}
