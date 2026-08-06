import { describe, it, expect } from 'vitest'
import { validarFechaGasto } from './fecha-gasto'

const HOY = '2026-07-29'

describe('validarFechaGasto', () => {
  it('acepta la fecha de hoy', () => {
    expect(validarFechaGasto(HOY, HOY)).toEqual({ ok: true })
  })

  it('acepta una fecha pasada', () => {
    expect(validarFechaGasto('2026-07-01', HOY)).toEqual({ ok: true })
  })

  it('rechaza la fecha vacía', () => {
    const r = validarFechaGasto('', HOY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('requerida')
  })

  it('rechaza una fecha futura: es un error de dedo, no un caso de negocio', () => {
    const r = validarFechaGasto('2026-07-30', HOY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('futura')
  })

  it('rechaza un formato que no es una fecha', () => {
    expect(validarFechaGasto('29/07/2026', HOY).ok).toBe(false)
  })

  it('acepta sin avisar cuando la fecha cae dentro de la vigencia', () => {
    expect(validarFechaGasto('2026-07-15', HOY, '2026-01-01', '2026-12-31')).toEqual({ ok: true })
  })

  it('avisa pero permite cuando la fecha es anterior al inicio de vigencia', () => {
    const r = validarFechaGasto('2025-12-31', HOY, '2026-01-01', '2026-12-31')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.aviso).toContain('vigencia')
  })

  it('avisa pero permite cuando la fecha es posterior al vencimiento', () => {
    const r = validarFechaGasto('2026-07-15', HOY, '2024-01-01', '2025-12-31')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.aviso).toContain('vigencia')
  })

  it('no avisa cuando la vigencia no se conoce', () => {
    expect(validarFechaGasto('2026-07-15', HOY)).toEqual({ ok: true })
  })

  it('no avisa cuando la vigencia llega con el N/D que devuelve el flujo', () => {
    expect(validarFechaGasto('2026-07-15', HOY, 'N/D', 'N/D')).toEqual({ ok: true })
  })
})
