import { describe, it, expect, afterEach } from 'vitest'
import { fechaRenovacion, diasHastaRenovacion, estadoRenovacion, fechaEnHonduras } from './fechas'

describe('fechaRenovacion', () => {
  it('devuelve el último día del mes como texto ISO', () => {
    expect(fechaRenovacion('2026-08')).toBe('2026-08-31')
  })

  it('maneja meses de 30 días', () => {
    expect(fechaRenovacion('2026-09')).toBe('2026-09-30')
  })

  it('maneja febrero de año bisiesto', () => {
    expect(fechaRenovacion('2028-02')).toBe('2028-02-29')
  })

  it('maneja febrero de año no bisiesto', () => {
    expect(fechaRenovacion('2027-02')).toBe('2027-02-28')
  })

  it('devuelve null para vacío, null y undefined', () => {
    expect(fechaRenovacion('')).toBeNull()
    expect(fechaRenovacion(null)).toBeNull()
    expect(fechaRenovacion(undefined)).toBeNull()
  })

  it('devuelve null para formatos inválidos', () => {
    expect(fechaRenovacion('2026-13')).toBeNull()
    expect(fechaRenovacion('2026-00')).toBeNull()
    expect(fechaRenovacion('2026-08-15')).toBeNull()
    expect(fechaRenovacion('agosto')).toBeNull()
  })
})

describe('fechaEnHonduras', () => {
  it('a las 19:00 de Honduras sigue siendo el mismo día, aunque en UTC ya sea el siguiente', () => {
    // 2026-09-01T01:00:00Z = 31 de agosto, 19:00 en Tegucigalpa (UTC−6).
    expect(fechaEnHonduras(new Date('2026-09-01T01:00:00Z'))).toBe('2026-08-31')
  })

  it('a las 00:30 de Honduras ya es el día nuevo', () => {
    expect(fechaEnHonduras(new Date('2026-09-01T06:30:00Z'))).toBe('2026-09-01')
  })
})

describe('diasHastaRenovacion', () => {
  it('el primer día del mes faltan los días que quedan del mes', () => {
    expect(diasHastaRenovacion('2026-08', new Date('2026-08-01T15:00:00Z'))).toBe(30)
  })

  it('el último día del mes es 0, no negativo', () => {
    expect(diasHastaRenovacion('2026-08', new Date('2026-08-31T15:00:00Z'))).toBe(0)
  })

  it('el mes siguiente ya está vencida', () => {
    expect(diasHastaRenovacion('2026-08', new Date('2026-09-01T15:00:00Z'))).toBe(-1)
  })

  it('una licencia del mes en curso NO está vencida a mitad de mes', () => {
    expect(diasHastaRenovacion('2026-08', new Date('2026-08-15T15:00:00Z'))).toBeGreaterThanOrEqual(0)
  })

  it('devuelve null si no hay fecha de renovación', () => {
    expect(diasHastaRenovacion('', new Date('2026-08-01T15:00:00Z'))).toBeNull()
  })

  // ── Regresión del defecto corregido ────────────────────────
  // Vercel corre en UTC, no en Honduras. Con aritmética en hora local del
  // proceso, a las 19:00 del último día del mes el servidor ya estaba en el día
  // siguiente y la licencia figuraba VENCIDA seis horas antes de tiempo.
  it('a las 19:00 del último día del mes sigue siendo 0, no -1', () => {
    expect(diasHastaRenovacion('2026-08', new Date('2026-09-01T01:00:00Z'))).toBe(0)
  })

  it('a las 18:30 del día 15 no adelanta el conteo', () => {
    const tarde    = diasHastaRenovacion('2026-08', new Date('2026-08-16T00:30:00Z')) // 15, 18:30 HN
    const mediodia = diasHastaRenovacion('2026-08', new Date('2026-08-15T18:00:00Z')) // 15, 12:00 HN
    expect(tarde).toBe(mediodia)
  })

  const TZ_ORIGINAL = process.env.TZ
  afterEach(() => { process.env.TZ = TZ_ORIGINAL })

  it('el resultado no depende de la zona horaria del proceso', () => {
    const instante = new Date('2026-09-01T01:00:00Z')
    const zonas = ['UTC', 'America/Tegucigalpa', 'Asia/Tokyo', 'Pacific/Kiritimati']
    const resultados = zonas.map(tz => {
      process.env.TZ = tz
      return diasHastaRenovacion('2026-08', instante)
    })
    expect(new Set(resultados).size).toBe(1)
    expect(resultados[0]).toBe(0)
  })

  it('fechaRenovacion tampoco depende de la zona del proceso', () => {
    const zonas = ['UTC', 'America/Tegucigalpa', 'Pacific/Kiritimati']
    const resultados = zonas.map(tz => {
      process.env.TZ = tz
      return fechaRenovacion('2026-08')
    })
    expect(new Set(resultados).size).toBe(1)
    expect(resultados[0]).toBe('2026-08-31')
  })
})

describe('estadoRenovacion', () => {
  it('clasifica por umbrales', () => {
    expect(estadoRenovacion(-1)).toBe('vencida')
    expect(estadoRenovacion(0)).toBe('urgente')
    expect(estadoRenovacion(7)).toBe('urgente')
    expect(estadoRenovacion(8)).toBe('proxima')
    expect(estadoRenovacion(30)).toBe('proxima')
    expect(estadoRenovacion(31)).toBe('lejana')
  })
})
