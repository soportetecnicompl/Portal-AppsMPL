import { describe, expect, it } from 'vitest'
import { avisoDevolucion, devolucionSinProblema } from './devolucion-avisos'

describe('avisoDevolucion', () => {
  it('solicitado: nombra el correo', () => {
    expect(avisoDevolucion({ estado: 'solicitado' }, 'ana@gmail.com'))
      .toBe('Se envió la constancia de devolución a ana@gmail.com')
  })
  it('solicitado sin correo (o vacío): texto genérico', () => {
    const generico = 'Se envió la constancia de devolución al correo personal de la persona'
    expect(avisoDevolucion({ estado: 'solicitado' })).toBe(generico)
    expect(avisoDevolucion({ estado: 'solicitado' }, '  ')).toBe(generico)
  })
  it('sin_correo', () => {
    expect(avisoDevolucion({ estado: 'sin_correo' }))
      .toBe('La persona no tiene correo personal: no se pudo enviar la constancia de devolución')
  })
  it('no_enviado', () => {
    expect(avisoDevolucion({ estado: 'no_enviado', mensaje: 'x' }))
      .toBe('La constancia se creó pero el correo no salió; reenvíala desde Firmas')
  })
  it('ya_existia', () => {
    expect(avisoDevolucion({ estado: 'ya_existia' })).toBe('Ya tiene una constancia de devolución pendiente')
  })
  it('no_aplica: sin aviso', () => {
    expect(avisoDevolucion({ estado: 'no_aplica' })).toBe('')
  })
  it('error: usa el mensaje, o uno genérico', () => {
    expect(avisoDevolucion({ estado: 'error', mensaje: 'Sin plantilla' })).toBe('Sin plantilla')
    expect(avisoDevolucion({ estado: 'error', mensaje: '  ' })).toBe('No se pudo pedir la constancia de devolución')
    expect(avisoDevolucion({ estado: 'error' })).toBe('No se pudo pedir la constancia de devolución')
  })
})

describe('devolucionSinProblema', () => {
  it('solicitado, ya_existia y no_aplica no son problema', () => {
    expect(devolucionSinProblema({ estado: 'solicitado' })).toBe(true)
    expect(devolucionSinProblema({ estado: 'ya_existia' })).toBe(true)
    expect(devolucionSinProblema({ estado: 'no_aplica' })).toBe(true)
  })
  it('sin_correo, no_enviado y error sí lo son', () => {
    expect(devolucionSinProblema({ estado: 'sin_correo' })).toBe(false)
    expect(devolucionSinProblema({ estado: 'no_enviado' })).toBe(false)
    expect(devolucionSinProblema({ estado: 'error' })).toBe(false)
  })
})
