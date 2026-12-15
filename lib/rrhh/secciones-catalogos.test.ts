import { describe, it, expect } from 'vitest'
import { seccionActiva, seccionesVisibles } from './secciones-catalogos'

describe('seccionesVisibles', () => {
  it('Estructura, Políticas y Plantillas son para todos; Clima y Casos solo con permiso', () => {
    expect(seccionesVisibles({ clima: false, casos: false })).toEqual(['estructura', 'politicas', 'plantillas'])
    expect(seccionesVisibles({ clima: true, casos: false })).toEqual(['estructura', 'politicas', 'plantillas', 'clima'])
    expect(seccionesVisibles({ clima: true, casos: true })).toEqual(['estructura', 'politicas', 'plantillas', 'clima', 'casos'])
  })
})

describe('seccionActiva', () => {
  const sin = seccionesVisibles({ clima: false, casos: false })
  it('abre la pedida si existe para esta persona', () => {
    expect(seccionActiva('plantillas', sin)).toBe('plantillas')
  })
  it('una pestaña que la persona no tiene (o un valor inventado) abre la primera', () => {
    expect(seccionActiva('casos', sin)).toBe('estructura')
    expect(seccionActiva('clima', sin)).toBe('estructura')
    expect(seccionActiva('cualquier-cosa', sin)).toBe('estructura')
    expect(seccionActiva(undefined, sin)).toBe('estructura')
  })
})
