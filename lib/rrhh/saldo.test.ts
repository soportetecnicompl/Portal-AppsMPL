import { describe, it, expect } from 'vitest'
import { PERIODOS_ACUMULABLES, calcularSaldo, periodosDe } from './saldo'

const HOY = '2026-08-21'

describe('periodosDe', () => {
  it('antes del primer año no hay ningún período', () => {
    expect(periodosDe('2026-01-01', HOY)).toEqual([])
  })

  it('al cumplir el primer año aparece el período 1 con 10 días', () => {
    const p = periodosDe('2025-08-21', HOY)
    expect(p).toHaveLength(1)
    expect(p[0]).toMatchObject({ numero: 1, dias_derecho: 10, desde: '2025-08-21' })
  })

  it('el día ANTES del aniversario todavía no genera el período', () => {
    expect(periodosDe('2025-08-22', HOY)).toEqual([])
  })

  /** La escala del artículo 346 aplicada período por período. */
  it('seis años dan seis períodos con la escala completa', () => {
    const p = periodosDe('2020-08-21', HOY)
    expect(p.map(x => x.numero)).toEqual([1, 2, 3, 4, 5, 6])
    expect(p.map(x => x.dias_derecho)).toEqual([10, 12, 15, 20, 20, 20])
  })

  it('cada período va de aniversario a aniversario', () => {
    const p = periodosDe('2020-08-21', HOY)
    expect(p[0]).toMatchObject({ desde: '2020-08-21', hasta: '2021-08-20' })
    expect(p[1]).toMatchObject({ desde: '2021-08-21', hasta: '2022-08-20' })
  })

  it('sin fecha de ingreso no inventa períodos', () => {
    expect(periodosDe(null, HOY)).toEqual([])
  })
})

describe('calcularSaldo', () => {
  const seisAnios = periodosDe('2020-08-21', HOY)

  it('sin ausencias, todo lo no vencido está disponible', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomados: [], hoy: HOY })
    // Solo los últimos PERIODOS_ACUMULABLES siguen vivos.
    const vivos = seisAnios.slice(-PERIODOS_ACUMULABLES)
    expect(s.disponible).toBe(vivos.reduce((n, p) => n + p.dias_derecho, 0))
    expect(s.tomado).toBe(0)
  })

  it('lo que excede los períodos acumulables se marca vencido, no desaparece', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomados: [], hoy: HOY })
    const total = seisAnios.reduce((n, p) => n + p.dias_derecho, 0)
    expect(s.vencido).toBe(total - s.disponible)
    // El invariante: nada se pierde sin quedar contabilizado.
    expect(s.disponible + s.tomado + s.vencido).toBe(total)
  })

  it('descuenta los días tomados del período al que se imputaron', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomados: [{ periodo: 6, dias: 5 }], hoy: HOY })
    const p6 = s.detalle.find(d => d.numero === 6)!
    expect(p6.tomado).toBe(5)
    expect(p6.disponible).toBe(p6.derecho - 5)
    expect(s.tomado).toBe(5)
  })

  /**
   * Los días sin período imputado se consumen del más VIEJO que siga vivo. Es lo favorable al
   * colaborador: gasta primero lo que está por vencerse. La alternativa —consumir del más
   * nuevo— haría que se le venzan días teniendo saldo, que es el peor resultado posible.
   */
  it('los días sin imputar consumen primero el período más viejo que sigue vivo', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomados: [{ periodo: null, dias: 3 }], hoy: HOY })
    const vivos = s.detalle.filter(d => !d.vencido_total)
    expect(vivos[0].tomado).toBe(3)
    expect(vivos[1].tomado).toBe(0)
  })

  it('un consumo sin imputar que excede un período se derrama al siguiente', () => {
    const vivos = seisAnios.slice(-PERIODOS_ACUMULABLES)
    const primero = vivos[0].dias_derecho
    const s = calcularSaldo({
      periodos: seisAnios,
      tomados: [{ periodo: null, dias: primero + 4 }],
      hoy: HOY,
    })
    const d = s.detalle.filter(x => !x.vencido_total)
    expect(d[0].tomado).toBe(primero)
    expect(d[1].tomado).toBe(4)
  })

  it('no deja disponible negativo aunque se hayan tomado más días que el derecho', () => {
    const s = calcularSaldo({ periodos: seisAnios, tomados: [{ periodo: null, dias: 9999 }], hoy: HOY })
    expect(s.disponible).toBe(0)
    expect(s.detalle.every(d => d.disponible >= 0)).toBe(true)
    // El exceso se reporta en vez de esconderse: es un dato que RRHH tiene que ver.
    expect(s.excedido).toBeGreaterThan(0)
  })

  it('los días iniciales del Excel suman al derecho del período', () => {
    const uno = periodosDe('2025-08-21', HOY)
    const conCarga = uno.map(p => ({ ...p, dias_iniciales: 4 }))
    const s = calcularSaldo({ periodos: conCarga, tomados: [], hoy: HOY })
    expect(s.disponible).toBe(10 + 4)
  })

  it('alguien sin períodos tiene saldo cero, no error', () => {
    const s = calcularSaldo({ periodos: [], tomados: [], hoy: HOY })
    expect(s).toMatchObject({ disponible: 0, tomado: 0, vencido: 0, excedido: 0 })
    expect(s.detalle).toEqual([])
  })
})
