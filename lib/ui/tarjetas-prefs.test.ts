import { describe, it, expect } from 'vitest'
import { COLUMNAS, leerPrefs, PREFS_POR_DEFECTO, serializarPrefs, TAMANOS } from './tarjetas-prefs'

describe('preferencias de tarjetas', () => {
  it('sin nada guardado, valores por defecto', () => {
    expect(leerPrefs(null)).toEqual(PREFS_POR_DEFECTO)
    expect(leerPrefs(undefined)).toEqual(PREFS_POR_DEFECTO)
    expect(leerPrefs('')).toEqual(PREFS_POR_DEFECTO)
  })

  it('lo que se guarda se lee igual', () => {
    const prefs = { orientacion: 'horizontal', tamano: 'grande' } as const
    expect(leerPrefs(serializarPrefs(prefs))).toEqual(prefs)
  })

  it('texto roto o que no es un objeto cae al valor por defecto', () => {
    for (const crudo of ['{no es json', 'null', '"texto"', '42', '[1,2]']) {
      expect(leerPrefs(crudo), crudo).toEqual(PREFS_POR_DEFECTO)
    }
  })

  it('un campo inválido no deshace el otro', () => {
    expect(leerPrefs('{"orientacion":"diagonal","tamano":"grande"}'))
      .toEqual({ orientacion: 'vertical', tamano: 'grande' })
    expect(leerPrefs('{"orientacion":"horizontal","tamano":"enorme"}'))
      .toEqual({ orientacion: 'horizontal', tamano: 'normal' })
  })

  it('cada tamaño tiene sus columnas, y el compacto trae más que el grande', () => {
    for (const t of TAMANOS) expect(COLUMNAS[t]).toContain('grid-cols-')
    expect(COLUMNAS.compacto).toContain('xl:grid-cols-5')
    expect(COLUMNAS.grande).not.toContain('lg:grid-cols-3')
  })

  it('devuelve una copia: mutar el resultado no toca los valores por defecto', () => {
    const a = leerPrefs(null)
    a.tamano = 'grande'
    expect(leerPrefs(null).tamano).toBe('normal')
  })
})
