import { describe, it, expect, afterEach } from 'vitest'
import { moneda, numero, porcentaje, fechaHora, fechaCorta, hora, diaCompleto } from './formato'

describe('moneda', () => {
  it('sin decimales por defecto', () => {
    expect(moneda(1234)).toBe('$1,234')
  })

  it('con decimales cuando se piden', () => {
    expect(moneda(1234.567, { decimales: 2 })).toBe('$1,234.57')
  })

  it('agrupa miles y millones', () => {
    expect(moneda(1234567)).toBe('$1,234,567')
  })

  it('cero y negativos', () => {
    expect(moneda(0)).toBe('$0')
    expect(moneda(-50)).toBe('-$50')
  })

  it('valores no finitos caen a $0', () => {
    expect(moneda(NaN)).toBe('$0')
    expect(moneda(Infinity)).toBe('$0')
  })
})

describe('numero', () => {
  it('agrupa miles sin símbolo', () => {
    expect(numero(1234567)).toBe('1,234,567')
  })

  it('valores no finitos caen a 0', () => {
    expect(numero(NaN)).toBe('0')
  })
})

describe('porcentaje', () => {
  it('redondea a entero y añade el signo', () => {
    expect(porcentaje(85.4)).toBe('85%')
  })
})

// ── Fechas mostradas ──────────────────────────────────────────
// El instante de prueba es el viernes 21 de agosto de 2026 a las 19:30 en
// Honduras, que en UTC ya es el sábado 22. Con la zona del proceso (UTC en
// Vercel) el historial agrupaba ese movimiento bajo el día siguiente.
const VIERNES_1930_HN = '2026-08-22T01:30:00Z'

describe('fechas mostradas en la zona de Honduras', () => {
  it('fechaHora usa el día de Honduras, no el del servidor', () => {
    const s = fechaHora(VIERNES_1930_HN)
    expect(s).toContain('21')
    expect(s).toContain('ago')
    expect(s).not.toContain('22')
  })

  it('fechaCorta usa el día de Honduras', () => {
    const s = fechaCorta(VIERNES_1930_HN)
    expect(s).toContain('21')
    expect(s).not.toContain('22')
  })

  it('hora devuelve la hora local de Honduras', () => {
    expect(hora(VIERNES_1930_HN)).toContain('7:30')
  })

  it('diaCompleto agrupa por el día correcto', () => {
    const s = diaCompleto(VIERNES_1930_HN)
    expect(s).toContain('viernes')
    expect(s).toContain('21')
    expect(s).not.toContain('sábado')
  })

  it('a mediodía no hay ambigüedad posible', () => {
    expect(diaCompleto('2026-08-21T18:00:00Z')).toContain('viernes')
  })

  it('toleran una fecha vacía o inválida sin romper', () => {
    for (const fn of [fechaHora, fechaCorta, hora, diaCompleto]) {
      expect(fn('')).toBe('—')
      expect(fn('no-es-fecha')).toBe('—')
    }
  })

  const TZ_ORIGINAL = process.env.TZ
  afterEach(() => { process.env.TZ = TZ_ORIGINAL })

  it('el resultado no depende de la zona del proceso', () => {
    const zonas = ['UTC', 'America/Tegucigalpa', 'Asia/Tokyo', 'Pacific/Kiritimati']
    for (const fn of [fechaHora, fechaCorta, hora, diaCompleto]) {
      const salidas = zonas.map(tz => { process.env.TZ = tz; return fn(VIERNES_1930_HN) })
      expect(new Set(salidas).size).toBe(1)
    }
  })
})
