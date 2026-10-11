import { describe, it, expect } from 'vitest'
import {
  diasHabiles, esFechaIso, mesesDelRango, periodoAnterior, presetActivo,
  rangoDePreset, validarRango, ventanasMensuales, MAX_DIAS_RANGO, ANIO_MIN, ANIO_MAX,
} from './periodos'

describe('esFechaIso', () => {
  it('acepta fechas reales y rechaza las inexistentes o mal formadas', () => {
    expect(esFechaIso('2026-02-28')).toBe(true)
    expect(esFechaIso('2028-02-29')).toBe(true)
    expect(esFechaIso('2026-02-29')).toBe(false)
    expect(esFechaIso('2026-02-30')).toBe(false)
    expect(esFechaIso('2026-13-01')).toBe(false)
    expect(esFechaIso('26-01-01')).toBe(false)
    expect(esFechaIso(undefined)).toBe(false)
    expect(esFechaIso(20260101)).toBe(false)
  })
})

describe('rangoDePreset', () => {
  it('el mes contiene a hoy', () => {
    expect(rangoDePreset('mes', '2026-02-14')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' })
  })
  it('febrero bisiesto tiene 29 días', () => {
    expect(rangoDePreset('mes', '2028-02-10')).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' })
  })
  it('el trimestre es el calendario que contiene a hoy', () => {
    expect(rangoDePreset('trimestre', '2026-05-20')).toEqual({ desde: '2026-04-01', hasta: '2026-06-30' })
    expect(rangoDePreset('trimestre', '2026-12-31')).toEqual({ desde: '2026-10-01', hasta: '2026-12-31' })
    expect(rangoDePreset('trimestre', '2026-01-01')).toEqual({ desde: '2026-01-01', hasta: '2026-03-31' })
  })
  it('el año es el calendario que contiene a hoy', () => {
    expect(rangoDePreset('anio', '2026-07-01')).toEqual({ desde: '2026-01-01', hasta: '2026-12-31' })
  })
})

describe('validarRango', () => {
  const HOY = '2026-05-20'
  it('sin parámetros usa el mes en curso y NO avisa (es la primera carga)', () => {
    expect(validarRango({}, HOY)).toEqual({ rango: { desde: '2026-05-01', hasta: '2026-05-31' }, corregido: false })
  })
  it('un rango válido pasa tal cual, incluso de un solo día', () => {
    expect(validarRango({ desde: '2026-03-10', hasta: '2026-03-10' }, HOY))
      .toEqual({ rango: { desde: '2026-03-10', hasta: '2026-03-10' }, corregido: false })
  })
  it('un rango invertido vuelve al mes y avisa', () => {
    const r = validarRango({ desde: '2026-04-10', hasta: '2026-04-01' }, HOY)
    expect(r.rango).toEqual({ desde: '2026-05-01', hasta: '2026-05-31' })
    expect(r.corregido).toBe(true)
    expect(r.motivo).toMatch(/posterior/)
  })
  it('una fecha inexistente vuelve al mes y avisa', () => {
    const r = validarRango({ desde: '2026-02-30', hasta: '2026-03-10' }, HOY)
    expect(r.corregido).toBe(true)
    expect(r.motivo).toMatch(/no son válidas/)
  })
  it('con una sola de las dos fechas también corrige', () => {
    expect(validarRango({ desde: '2026-02-01' }, HOY).corregido).toBe(true)
  })
  it('más de cinco años vuelve al mes y avisa', () => {
    const r = validarRango({ desde: '2020-01-01', hasta: '2026-12-31' }, HOY)
    expect(r.corregido).toBe(true)
    expect(r.motivo).toMatch(/5 años/)
  })
  it('justo el máximo pasa y un día más no', () => {
    expect(MAX_DIAS_RANGO).toBe(1826)
    expect(validarRango({ desde: '2021-01-01', hasta: '2025-12-31' }, HOY).corregido).toBe(false) // 1826 días
    expect(validarRango({ desde: '2020-12-31', hasta: '2025-12-31' }, HOY).corregido).toBe(true)  // 1827 días
  })
  it('un año fuera de 1900..2100 vuelve al mes y avisa (9999 colgaba ventanasMensuales)', () => {
    expect([ANIO_MIN, ANIO_MAX]).toEqual([1900, 2100])
    const mes = { desde: '2026-05-01', hasta: '2026-05-31' }
    const motivo = 'Las fechas deben estar entre 1900 y 2100; se muestra el mes en curso.'
    expect(validarRango({ desde: '2026-01-01', hasta: '9999-12-31' }, HOY)).toEqual({ rango: mes, corregido: true, motivo })
    const ambos = validarRango({ desde: '9999-12-01', hasta: '9999-12-31' }, HOY)
    expect(ambos.rango).toEqual(mes)
    expect(ambos.corregido).toBe(true)
    const bajo = validarRango({ desde: '0001-01-01', hasta: '2026-01-01' }, HOY)
    expect(bajo.corregido).toBe(true)
    expect(bajo.rango).toEqual(mes)
  })
  it('el límite de años: 2100 pasa y 2101 no', () => {
    expect(validarRango({ desde: '2100-12-01', hasta: '2100-12-31' }, HOY).corregido).toBe(false)
    expect(validarRango({ desde: '2101-01-01', hasta: '2101-01-02' }, HOY).corregido).toBe(true)
  })
  it('un rango validado siempre termina de partirse en ventanas', () => {
    const { rango } = validarRango({ desde: '9999-12-01', hasta: '9999-12-31' }, HOY)
    expect(ventanasMensuales(rango).length).toBeLessThanOrEqual(2)
  })
})

describe('periodoAnterior', () => {
  it('es el tramo inmediato anterior de igual duración', () => {
    expect(periodoAnterior({ desde: '2026-03-01', hasta: '2026-03-31' }))
      .toEqual({ desde: '2026-01-29', hasta: '2026-02-28' })
  })
  it('un día tiene como anterior el día anterior', () => {
    expect(periodoAnterior({ desde: '2026-03-10', hasta: '2026-03-10' }))
      .toEqual({ desde: '2026-03-09', hasta: '2026-03-09' })
  })
  it('cruza el cambio de año', () => {
    expect(periodoAnterior({ desde: '2026-01-01', hasta: '2026-01-31' }))
      .toEqual({ desde: '2025-12-01', hasta: '2025-12-31' })
  })
})

describe('diasHabiles', () => {
  const SIN = new Set<string>()
  it('cuenta de lunes a viernes', () => {
    expect(diasHabiles({ desde: '2026-03-02', hasta: '2026-03-08' }, SIN)).toBe(5) // lun-dom
  })
  it('un feriado entre semana resta', () => {
    expect(diasHabiles({ desde: '2026-03-02', hasta: '2026-03-08' }, new Set(['2026-03-04']))).toBe(4)
  })
  it('un feriado en domingo no resta', () => {
    expect(diasHabiles({ desde: '2026-03-02', hasta: '2026-03-08' }, new Set(['2026-03-08']))).toBe(5)
  })
  it('un rango de solo fin de semana tiene cero', () => {
    expect(diasHabiles({ desde: '2026-03-07', hasta: '2026-03-08' }, SIN)).toBe(0)
  })
})

describe('ventanasMensuales y mesesDelRango', () => {
  it('parte un rango en tramos por mes calendario', () => {
    expect(ventanasMensuales({ desde: '2026-01-15', hasta: '2026-03-10' })).toEqual([
      { desde: '2026-01-15', hasta: '2026-01-31' },
      { desde: '2026-02-01', hasta: '2026-02-28' },
      { desde: '2026-03-01', hasta: '2026-03-10' },
    ])
  })
  it('un rango dentro de un mes es una sola ventana', () => {
    expect(ventanasMensuales({ desde: '2026-03-05', hasta: '2026-03-05' }))
      .toEqual([{ desde: '2026-03-05', hasta: '2026-03-05' }])
  })
  it('febrero bisiesto cierra el 29', () => {
    expect(ventanasMensuales({ desde: '2028-02-01', hasta: '2028-02-29' }))
      .toEqual([{ desde: '2028-02-01', hasta: '2028-02-29' }])
  })
  it('los meses del rango salen como YYYY-MM', () => {
    expect(mesesDelRango({ desde: '2025-12-20', hasta: '2026-02-03' })).toEqual(['2025-12', '2026-01', '2026-02'])
  })
})

describe('presetActivo', () => {
  const HOY = '2026-05-20'
  it('reconoce cada botón rápido', () => {
    expect(presetActivo(rangoDePreset('mes', HOY), HOY)).toBe('mes')
    expect(presetActivo(rangoDePreset('trimestre', HOY), HOY)).toBe('trimestre')
    expect(presetActivo(rangoDePreset('anio', HOY), HOY)).toBe('anio')
  })
  it('un rango libre no activa ninguno', () => {
    expect(presetActivo({ desde: '2026-05-02', hasta: '2026-05-31' }, HOY)).toBeNull()
  })
})
