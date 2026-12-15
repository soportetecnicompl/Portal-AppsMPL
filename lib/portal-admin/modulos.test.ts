import { describe, it, expect } from 'vitest'
import { modulosConmutables, esModuloConmutable, idsDeshabilitados, avisoDeModuloDeshabilitado, ocultarTarjeta } from './modulos'
import { buscarPortalPorId } from '@/lib/portales'

describe('módulos conmutables', () => {
  it('son todos los del catálogo más Seguros, cada uno una sola vez', () => {
    const ids = modulosConmutables().map(p => p.id)
    expect(ids).toEqual(expect.arrayContaining(['rrhh', 'nomina', 'inventario', 'it-manager', 'seguros', 'reclamos', 'polizas', 'ordenes-trabajo']))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('Nómina, Inventario y Seguros sí se conmutan', () => {
    for (const id of ['nomina', 'inventario', 'seguros']) expect(esModuloConmutable(id)).toBe(true)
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

describe('Seguros apagado apaga sus tres módulos', () => {
  it('Reclamos, Pólizas y Órdenes cuentan como apagados, sin que tengan fila propia', () => {
    const r = idsDeshabilitados([{ portal_id: 'seguros', habilitado: false }])
    expect([...r].sort()).toEqual(['ordenes-trabajo', 'polizas', 'reclamos', 'seguros'])
  })

  it('no toca a los demás módulos', () => {
    const r = idsDeshabilitados([{ portal_id: 'seguros', habilitado: false }])
    for (const id of ['rrhh', 'it-manager', 'nomina', 'inventario']) expect(r.has(id)).toBe(false)
  })

  it('un hijo apagado solo no apaga a Seguros ni a los hermanos', () => {
    const r = idsDeshabilitados([{ portal_id: 'reclamos', habilitado: false }])
    expect([...r]).toEqual(['reclamos'])
  })
})

describe('ocultarTarjeta', () => {
  const nomina = buscarPortalPorId('nomina')!
  const rrhh = buscarPortalPorId('rrhh')!
  const seguros = buscarPortalPorId('seguros')!

  it('esconde todo lo que está apagado, exista o no', () => {
    expect(ocultarTarjeta(nomina, new Set(['nomina']))).toBe(true)
    expect(ocultarTarjeta(rrhh, new Set(['rrhh']))).toBe(true)
    expect(ocultarTarjeta(seguros, new Set(['seguros']))).toBe(true)
  })

  it('un módulo encendido se sigue viendo (Nómina sin construir, como Próximamente)', () => {
    expect(ocultarTarjeta(nomina, new Set())).toBe(false)
    expect(ocultarTarjeta(rrhh, new Set(['nomina']))).toBe(false)
  })
})

describe('avisoDeModuloDeshabilitado', () => {
  it('nombra el módulo y habla de usted', () => {
    expect(avisoDeModuloDeshabilitado('Reclamos')).toBe(
      'Reclamos está deshabilitado por ahora. Si lo necesita, consulte con el administrador.',
    )
  })
})
