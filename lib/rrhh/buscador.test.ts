import { describe, it, expect } from 'vitest'
import { menuDeAlcance } from './menu'
import { normalizarConsulta, coincide, pantallasQueCoinciden, topar } from './buscador'

describe('buscador (regla pura)', () => {
  it('menos de 2 caracteres no busca', () => {
    expect(normalizarConsulta(' a ')).toBeNull()
    expect(normalizarConsulta('ab')).toBe('ab')
  })
  it('recorta a 60', () => expect(normalizarConsulta('x'.repeat(80))!.length).toBe(60))
  it('sin acentos ni mayúsculas: "jose" encuentra a "José Núñez"', () => {
    expect(coincide('José Núñez', 'jose nu')).toBe(true)
  })
  it('los comodines son texto literal (Review Focus 1)', () => {
    expect(coincide('Ana Pérez', '%')).toBe(false)
    expect(coincide('Ana Pérez', '_a')).toBe(false)
    expect(coincide('100% remoto', '0%')).toBe(true)
    expect(coincide('Ana (MPL)', '(mpl')).toBe(true)
    expect(coincide('Ana, Pérez', 'a,')).toBe(true)
  })
  it('pantallas: solo las del menú de quien busca', () => {
    const r = pantallasQueCoinciden(menuDeAlcance('propio'), 'catal')
    expect(r).toEqual([])
    expect(pantallasQueCoinciden(menuDeAlcance('todos'), 'catal')[0]).toMatchObject({ href: '/portales/rrhh/catalogos', grupo: 'pantallas' })
  })
  it('topa en 8', () => expect(topar(Array.from({ length: 12 }, (_, i) => i))).toHaveLength(8))
})
