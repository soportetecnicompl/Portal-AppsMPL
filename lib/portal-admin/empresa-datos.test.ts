import { describe, expect, it } from 'vitest'
import { CAMPOS_EMPRESA, datosPendientes } from './empresa-datos'

const completa = Object.fromEntries(CAMPOS_EMPRESA.map(c => [c.campo, 'x']))

describe('datosPendientes', () => {
  it('una empresa completa no debe nada', () => {
    expect(datosPendientes(completa)).toEqual([])
  })

  it('nombra lo que está vacío, en blanco o no existe todavía', () => {
    expect(datosPendientes({ ...completa, rtn: '', ciudad: '  ', telefono: undefined }))
      .toEqual(['RTN', 'Ciudad', 'Teléfono'])
  })
})
