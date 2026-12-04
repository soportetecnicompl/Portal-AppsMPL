import { describe, it, expect } from 'vitest'
import { estadoEfectivo, puedeFirmar, caducaEl, DIAS_VALIDEZ } from './solicitud'

const CADUCA = '2026-12-11T12:00:00.000Z'
const exacto = new Date(CADUCA)

describe('estadoEfectivo', () => {
  it('pendiente antes de caducar (1 ms antes)', () => {
    const ahora = new Date(exacto.getTime() - 1)
    expect(estadoEfectivo({ estado: 'pendiente', caduca_el: CADUCA }, ahora)).toBe('pendiente')
  })

  it('pasa a vencida exactamente en caduca_el', () => {
    expect(estadoEfectivo({ estado: 'pendiente', caduca_el: CADUCA }, exacto)).toBe('vencida')
  })

  it('vencida después de caduca_el', () => {
    const ahora = new Date(exacto.getTime() + 1)
    expect(estadoEfectivo({ estado: 'pendiente', caduca_el: CADUCA }, ahora)).toBe('vencida')
  })

  it('firmada y anulada no cambian con el tiempo', () => {
    const tarde = new Date(exacto.getTime() + 1e9)
    expect(estadoEfectivo({ estado: 'firmada', caduca_el: CADUCA }, tarde)).toBe('firmada')
    expect(estadoEfectivo({ estado: 'anulada', caduca_el: CADUCA }, tarde)).toBe('anulada')
  })

  it('caduca_el inválida se trata como vencida (falla cerrado)', () => {
    expect(estadoEfectivo({ estado: 'pendiente', caduca_el: 'no-es-fecha' }, new Date())).toBe('vencida')
  })
})

describe('puedeFirmar', () => {
  it('solo es true para pendiente', () => {
    expect(puedeFirmar('pendiente')).toBe(true)
    expect(puedeFirmar('firmada')).toBe(false)
    expect(puedeFirmar('vencida')).toBe(false)
    expect(puedeFirmar('anulada')).toBe(false)
  })
})

describe('caducaEl', () => {
  it('suma DIAS_VALIDEZ (7) días', () => {
    expect(DIAS_VALIDEZ).toBe(7)
    const ahora = new Date('2026-12-04T12:00:00.000Z')
    expect(caducaEl(ahora).toISOString()).toBe('2026-12-11T12:00:00.000Z')
  })

  it('no muta la fecha recibida', () => {
    const ahora = new Date('2026-12-04T12:00:00.000Z')
    caducaEl(ahora)
    expect(ahora.toISOString()).toBe('2026-12-04T12:00:00.000Z')
  })
})
