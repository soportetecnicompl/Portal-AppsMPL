import { describe, it, expect } from 'vitest'
import { cubreFecha, ordenarPolizasPorVigencia, esColectiva, formatoFechaCorta, tieneCoincidencia, agruparPolizas, polizaInicial } from './vigencia-poliza'

describe('cubreFecha', () => {
  it('true cuando la fecha cae dentro de la vigencia (inclusive)', () => {
    const p = { vigencia_desde: '2026-06-01', vencimiento: '2027-06-01' }
    expect(cubreFecha(p, '2026-08-22')).toBe(true)
    expect(cubreFecha(p, '2026-06-01')).toBe(true)
    expect(cubreFecha(p, '2027-06-01')).toBe(true)
  })

  it('false fuera de la vigencia', () => {
    const p = { vigencia_desde: '2026-09-01', vencimiento: '2027-09-01' }
    expect(cubreFecha(p, '2026-08-22')).toBe(false)
  })

  it('false cuando las fechas no vienen o vienen como N/D', () => {
    expect(cubreFecha({ vigencia_desde: 'N/D', vencimiento: 'N/D' }, '2026-08-22')).toBe(false)
    expect(cubreFecha({}, '2026-08-22')).toBe(false)
  })
})

describe('ordenarPolizasPorVigencia', () => {
  it('pone primero las que cubren hoy, conservando el orden relativo', () => {
    const vieja = { detalle_id: 'a', vigencia_desde: '2024-06-01', vencimiento: '2025-06-01' }
    const cubre1 = { detalle_id: 'b', vigencia_desde: '2026-06-01', vencimiento: '2027-06-01' }
    const futura = { detalle_id: 'c', vigencia_desde: '2026-09-01', vencimiento: '2027-09-01' }
    const cubre2 = { detalle_id: 'd', vigencia_desde: '2026-01-01', vencimiento: '2026-12-31' }
    const orden = ordenarPolizasPorVigencia([vieja, cubre1, futura, cubre2], '2026-08-22')
    expect(orden.map(p => p.detalle_id)).toEqual(['b', 'd', 'a', 'c'])
  })
})

describe('esColectiva', () => {
  it('detecta el ramo colectivo sin importar mayúsculas', () => {
    expect(esColectiva('Gastos Médicos Colectivo')).toBe(true)
    expect(esColectiva('Gastos Médicos Individual')).toBe(false)
    expect(esColectiva(undefined)).toBe(false)
  })
})

describe('formatoFechaCorta', () => {
  it('formatea AAAA-MM-DD como día mes año legible', () => {
    expect(formatoFechaCorta('2026-06-01')).toBe('01 jun 2026')
    expect(formatoFechaCorta('2027-12-15')).toBe('15 dic 2027')
  })

  it('devuelve null con fechas ausentes o no ISO', () => {
    expect(formatoFechaCorta('N/D')).toBeNull()
    expect(formatoFechaCorta(undefined)).toBeNull()
  })
})

describe('tieneCoincidencia', () => {
  it('true cuando el titular coincidió con la búsqueda', () => {
    expect(tieneCoincidencia({ coincide_titular: true })).toBe(true)
  })

  it('true cuando algún dependiente coincidió', () => {
    expect(tieneCoincidencia({ dependientes: [{ coincide: false }, { coincide: true }] })).toBe(true)
  })

  it('false sin coincidencias', () => {
    expect(tieneCoincidencia({ dependientes: [{}] })).toBe(false)
    expect(tieneCoincidencia({})).toBe(false)
  })
})

describe('agruparPolizas', () => {
  const hoy = '2026-08-24'
  const vigente = { detalle_id: 'a', vigencia_desde: '2026-01-01', vencimiento: '2027-01-01' }
  const vigenteCoincide = { detalle_id: 'b', vigencia_desde: '2026-01-01', vencimiento: '2027-01-01', coincide_titular: true }
  const vieja = { detalle_id: 'c', vigencia_desde: '2024-01-01', vencimiento: '2025-01-01' }
  const viejaCoincide = { detalle_id: 'd', vigencia_desde: '2024-01-01', vencimiento: '2025-01-01', coincide_titular: true }

  it('separa las que cubren hoy de las anteriores', () => {
    const g = agruparPolizas([vieja, vigente], hoy)
    expect(g.cubrenHoy.map(p => p.detalle_id)).toEqual(['a'])
    expect(g.anteriores.map(p => p.detalle_id)).toEqual(['c'])
  })

  it('dentro de cada grupo, las coincidencias van primero', () => {
    const g = agruparPolizas([vigente, vigenteCoincide, vieja, viejaCoincide], hoy)
    expect(g.cubrenHoy.map(p => p.detalle_id)).toEqual(['b', 'a'])
    expect(g.anteriores.map(p => p.detalle_id)).toEqual(['d', 'c'])
  })
})

describe('polizaInicial', () => {
  const hoy = '2026-08-24'
  it('prefiere la que coincide y cubre hoy', () => {
    const polizas = [
      { detalle_id: 'a', vigencia_desde: '2026-01-01', vencimiento: '2027-01-01' },
      { detalle_id: 'b', vigencia_desde: '2026-01-01', vencimiento: '2027-01-01', coincide_titular: true },
    ]
    expect(polizaInicial(polizas, hoy)).toBe('b')
  })

  it('sin coincidencias, la primera que cubre hoy', () => {
    const polizas = [
      { detalle_id: 'c', vigencia_desde: '2024-01-01', vencimiento: '2025-01-01' },
      { detalle_id: 'a', vigencia_desde: '2026-01-01', vencimiento: '2027-01-01' },
    ]
    expect(polizaInicial(polizas, hoy)).toBe('a')
  })

  it('sin vigentes, la primera de la lista', () => {
    const polizas = [{ detalle_id: 'c', vigencia_desde: '2024-01-01', vencimiento: '2025-01-01' }]
    expect(polizaInicial(polizas, hoy)).toBe('c')
  })

  it('null con lista vacía', () => {
    expect(polizaInicial([], hoy)).toBeNull()
  })
})
