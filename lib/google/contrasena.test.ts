import { describe, it, expect } from 'vitest'
import { generarContrasena, ALFABETO } from './contrasena'

describe('generarContrasena', () => {
  it('tiene 16 caracteres', () => {
    expect(generarContrasena()).toHaveLength(16)
  })

  it('usa solo el alfabeto declarado', () => {
    for (let i = 0; i < 200; i++) {
      for (const c of generarContrasena()) expect(ALFABETO).toContain(c)
    }
  })

  // Se dicta por teléfono o se copia a mano: l/1/I y O/0 son la fuente de los reintentos.
  it('el alfabeto no tiene caracteres ambiguos', () => {
    for (const c of 'lI1O0') expect(ALFABETO).not.toContain(c)
  })

  it('el alfabeto mezcla mayúsculas, minúsculas, dígitos y símbolos', () => {
    expect(ALFABETO).toMatch(/[a-z]/)
    expect(ALFABETO).toMatch(/[A-Z]/)
    expect(ALFABETO).toMatch(/[2-9]/)
    expect(ALFABETO).toMatch(/[-_@#%+=]/)
  })

  it('dos llamadas no dan lo mismo', () => {
    expect(generarContrasena()).not.toBe(generarContrasena())
  })
})
