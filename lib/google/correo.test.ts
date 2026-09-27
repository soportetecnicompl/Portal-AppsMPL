import { describe, it, expect } from 'vitest'
import { proponerCorreo } from './correo'

describe('proponerCorreo', () => {
  it('arma nombre.apellido en minúsculas', () => {
    expect(proponerCorreo('Ana', 'Paz', 'mpl.hn')).toBe('ana.paz@mpl.hn')
  })

  it('quita las tildes', () => {
    expect(proponerCorreo('José', 'Martínez', 'mpl.hn')).toBe('jose.martinez@mpl.hn')
  })

  it('la eñe se vuelve n', () => {
    expect(proponerCorreo('Begoña', 'Muñoz', 'mpl.hn')).toBe('begona.munoz@mpl.hn')
  })

  // El caso que rompe la regla ingenua: en Honduras casi todos tienen dos apellidos.
  it('con apellido compuesto usa solo el primero', () => {
    expect(proponerCorreo('Ana', 'Paz Rivera', 'mpl.hn')).toBe('ana.paz@mpl.hn')
  })

  it('con nombre compuesto usa solo el primero', () => {
    expect(proponerCorreo('María José', 'Paz', 'mpl.hn')).toBe('maria.paz@mpl.hn')
  })

  it('los espacios de más no ensucian el resultado', () => {
    expect(proponerCorreo('  Ana  ', '  Paz  ', 'mpl.hn')).toBe('ana.paz@mpl.hn')
  })

  it('descarta lo que no sea letra o número', () => {
    expect(proponerCorreo("D'Angelo", 'O´Brien', 'mpl.hn')).toBe('dangelo.obrien@mpl.hn')
  })

  it('sin apellido, usa solo el nombre y no deja el punto colgando', () => {
    expect(proponerCorreo('Ana', '', 'mpl.hn')).toBe('ana@mpl.hn')
  })

  it('sin nombre ni apellido devuelve cadena vacía, para que quien llama lo note', () => {
    expect(proponerCorreo('', '', 'mpl.hn')).toBe('')
  })

  it('el dominio se normaliza a minúsculas y sin arroba de más', () => {
    expect(proponerCorreo('Ana', 'Paz', '@MPL.HN')).toBe('ana.paz@mpl.hn')
  })
})
