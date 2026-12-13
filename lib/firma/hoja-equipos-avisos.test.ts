import { describe, expect, it } from 'vitest'
import { avisoHoja } from './hoja-equipos-avisos'

describe('avisoHoja', () => {
  it('solicitado: nombra el correo', () => {
    expect(avisoHoja({ estado: 'solicitado' }, 'ana@mpl.hn'))
      .toBe('Se envió la hoja de responsabilidad a ana@mpl.hn')
  })
  it('solicitado sin correo conocido: no deja un hueco', () => {
    expect(avisoHoja({ estado: 'solicitado' })).toBe('Se envió la hoja de responsabilidad al correo corporativo')
  })
  it('sin_correo', () => {
    expect(avisoHoja({ estado: 'sin_correo' }))
      .toBe('La persona no tiene correo corporativo: no se pudo enviar la hoja')
  })
  it('no_enviado', () => {
    expect(avisoHoja({ estado: 'no_enviado', mensaje: 'x' }))
      .toBe('La hoja se creó pero el correo no salió; reenvíala desde el botón')
  })
  it('ya_existia', () => {
    expect(avisoHoja({ estado: 'ya_existia' })).toBe('Ya tiene una hoja pendiente o firmada')
  })
  it('no_aplica: sin aviso', () => {
    expect(avisoHoja({ estado: 'no_aplica' })).toBe('')
  })
  it('error: usa el mensaje, o uno genérico', () => {
    expect(avisoHoja({ estado: 'error', mensaje: 'Sin plantilla' })).toBe('Sin plantilla')
    expect(avisoHoja({ estado: 'error' })).toBe('No se pudo pedir la hoja de responsabilidad')
  })
})
