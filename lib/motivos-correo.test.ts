import { describe, it, expect } from 'vitest'
import { MOTIVOS_FALLO_CORREO, motivoDeResend } from './motivos-correo'

describe('motivoDeResend', () => {
  it.each([
    ['missing_api_key', 'credencial'],
    ['invalid_api_key', 'credencial'],
    ['restricted_api_key', 'credencial'],
    ['invalid_access', 'credencial'],
    ['invalid_from_address', 'remitente'],
    ['validation_error', 'solicitud-invalida'],
    ['invalid_parameter', 'solicitud-invalida'],
    ['missing_required_field', 'solicitud-invalida'],
    ['invalid_attachment', 'solicitud-invalida'],
    ['rate_limit_exceeded', 'limite-de-tasa'],
    ['daily_quota_exceeded', 'cuota'],
    ['monthly_quota_exceeded', 'cuota'],
    ['application_error', 'servicio-de-correo'],
    ['internal_server_error', 'servicio-de-correo'],
  ] as const)('%s es %s', (nombre, esperado) => {
    expect(motivoDeResend(nombre)).toBe(esperado)
  })

  it('un código que no conoce cae en otro-rechazo, no se devuelve crudo', () => {
    expect(motivoDeResend('security_error')).toBe('otro-rechazo')
    expect(motivoDeResend('un_codigo_nuevo_de_resend')).toBe('otro-rechazo')
  })

  it('sin nombre es desconocido', () => {
    expect(motivoDeResend(undefined)).toBe('desconocido')
    expect(motivoDeResend('')).toBe('desconocido')
  })

  /**
   * LA propiedad que importa: lo que sale es SIEMPRE una etiqueta del vocabulario cerrado. Si
   * alguna vez devolviera el texto recibido, un nombre que trajera una dirección llegaría al log.
   */
  it('siempre devuelve una etiqueta del vocabulario, sea cual sea la entrada', () => {
    for (const entrada of ['ana@mpl.hn', 'Resend rechazó el envío: a@b.c', 'rate_limit_exceeded', undefined, '']) {
      expect(MOTIVOS_FALLO_CORREO).toContain(motivoDeResend(entrada))
    }
  })
})
