import { describe, it, expect } from 'vitest'
import { modulosConmutables, esModuloConmutable, idsDeshabilitados, avisoDeModuloDeshabilitado } from './modulos'

describe('módulos conmutables', () => {
  it('son los construidos del catálogo, y entre ellos están Reclamos, RRHH e IT Manager', () => {
    const ids = modulosConmutables().map(p => p.id)
    expect(ids).toEqual(expect.arrayContaining(['reclamos', 'rrhh', 'it-manager', 'polizas', 'ordenes-trabajo']))
  })

  it('los módulos sin construir (url "#") no se conmutan: ya se ven apagados', () => {
    expect(esModuloConmutable('nomina')).toBe(false)
    expect(esModuloConmutable('inventario')).toBe(false)
  })

  it('Administración no tiene interruptor: apagarse a sí misma no tendría vuelta', () => {
    expect(esModuloConmutable('admin')).toBe(false)
  })

  it('un id inventado no es conmutable', () => {
    expect(esModuloConmutable('no-existe')).toBe(false)
    expect(esModuloConmutable('')).toBe(false)
  })
})

describe('idsDeshabilitados', () => {
  it('sin filas, todo habilitado', () => {
    expect(idsDeshabilitados([]).size).toBe(0)
  })

  it('solo cuenta habilitado === false explícito', () => {
    const r = idsDeshabilitados([
      { portal_id: 'reclamos', habilitado: false },
      { portal_id: 'rrhh', habilitado: true },
      { portal_id: 'polizas', habilitado: null as unknown as boolean },
    ])
    expect([...r]).toEqual(['reclamos'])
  })
})

describe('avisoDeModuloDeshabilitado', () => {
  it('nombra el módulo y habla de usted', () => {
    expect(avisoDeModuloDeshabilitado('Reclamos')).toBe(
      'Reclamos está deshabilitado por ahora. Si lo necesita, consulte con el administrador.',
    )
  })
})
