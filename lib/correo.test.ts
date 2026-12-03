import { describe, it, expect, vi, afterEach } from 'vitest'
import { validarConfigCorreo } from './correo'

describe('validarConfigCorreo', () => {
  const completo = { RESEND_API_KEY: 're_abc123', CORREO_REMITENTE: 'Portal MPL <portal@mplasesores.com>' }

  it('devuelve la llave y el remitente cuando están las dos variables', () => {
    expect(validarConfigCorreo(completo)).toEqual({
      apiKey: 're_abc123',
      remitente: 'Portal MPL <portal@mplasesores.com>',
    })
  })

  it('nombra la variable que falta cuando no hay llave de Resend', () => {
    const res = validarConfigCorreo({ ...completo, RESEND_API_KEY: undefined })

    expect(res).toHaveProperty('error')
    expect((res as { error: string }).error).toContain('RESEND_API_KEY')
  })

  it('nombra la variable que falta cuando no hay remitente', () => {
    const res = validarConfigCorreo({ ...completo, CORREO_REMITENTE: undefined })

    expect(res).toHaveProperty('error')
    expect((res as { error: string }).error).toContain('CORREO_REMITENTE')
  })

  it('trata una variable en blanco como ausente', () => {
    const res = validarConfigCorreo({ ...completo, RESEND_API_KEY: '   ' })

    expect(res).toHaveProperty('error')
  })

  it('recorta los espacios alrededor de los valores', () => {
    expect(validarConfigCorreo({ RESEND_API_KEY: ' re_abc123 ', CORREO_REMITENTE: ' Portal <p@mplasesores.com> ' }))
      .toEqual({ apiKey: 're_abc123', remitente: 'Portal <p@mplasesores.com>' })
  })
})

/**
 * `enviarCorreo` devuelve, junto al `error`, un `motivo` de un vocabulario cerrado: es lo que permite
 * contar por qué fallan los envíos sin imprimir el texto de Resend, que puede traer la dirección.
 */
describe('enviarCorreo: el motivo del fallo', () => {
  const correo = { to: 'ana@mpl.hn', subject: 'x', html: '<p>x</p>', text: 'x' }

  async function conResend(envio: () => Promise<unknown>) {
    vi.resetModules()
    vi.doMock('resend', () => ({
      Resend: class {
        emails = { send: envio }
      },
    }))
    process.env.RESEND_API_KEY = 're_prueba'
    process.env.CORREO_REMITENTE = 'Portal <portal@mpl.hn>'
    vi.spyOn(console, 'error').mockImplementation(() => {})
    return (await import('./correo')).enviarCorreo(correo)
  }

  afterEach(() => {
    vi.doUnmock('resend')
    vi.restoreAllMocks()
  })

  it('un rechazo de la API trae el motivo derivado del nombre del error', async () => {
    const r = await conResend(async () => ({ data: null, error: { name: 'rate_limit_exceeded', message: 'Too many requests for ana@mpl.hn' } }))
    expect(r).toMatchObject({ motivo: 'limite-de-tasa' })
    // El error completo sigue para la pantalla del administrador…
    expect((r as { error: string }).error).toContain('Resend rechazó el envío')
    // …pero el motivo, que es lo que se cuenta en el log, no lleva ni la dirección ni el texto.
    expect(JSON.stringify((r as { motivo: string }).motivo)).not.toContain('@')
  })

  it('una excepción de red es "red"', async () => {
    const r = await conResend(async () => { throw new Error('ECONNRESET') })
    expect(r).toMatchObject({ motivo: 'red' })
  })

  it('la configuración que falta es "configuracion"', async () => {
    vi.resetModules()
    vi.doMock('resend', () => ({ Resend: class {} }))
    delete process.env.RESEND_API_KEY
    process.env.CORREO_REMITENTE = 'Portal <portal@mpl.hn>'
    const r = await (await import('./correo')).enviarCorreo(correo)
    expect(r).toMatchObject({ motivo: 'configuracion' })
    expect((r as { error: string }).error).toContain('RESEND_API_KEY')
  })

  it('el éxito no trae motivo', async () => {
    const r = await conResend(async () => ({ data: { id: 'x' }, error: null }))
    expect(r).toEqual({ success: true })
  })
})
