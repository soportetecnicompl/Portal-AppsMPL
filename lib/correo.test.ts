import { describe, it, expect } from 'vitest'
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
