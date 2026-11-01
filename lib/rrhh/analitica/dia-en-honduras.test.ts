import { describe, it, expect } from 'vitest'
import { evaluacionesDelPeriodo, evaluacionesSinFirmar } from './contratos'
import { diaEnHonduras } from './dia-en-honduras'

describe('diaEnHonduras', () => {
  it('un instante de la noche en Honduras (UTC ya es el día siguiente) cuenta como el día de Honduras', () => {
    // 20:00 en Honduras (UTC-6) = 02:00 UTC del día siguiente.
    expect(diaEnHonduras('2026-03-06T02:00:00Z')).toBe('2026-03-05')
    expect(diaEnHonduras('2026-03-06T02:00:00+00:00')).toBe('2026-03-05')
  })
  it('un instante del día en Honduras conserva su día', () => {
    expect(diaEnHonduras('2026-03-05T15:00:00Z')).toBe('2026-03-05')
  })
  it('el límite: 06:00 UTC ya es medianoche en Honduras (mismo día); 05:59 UTC todavía es el anterior', () => {
    expect(diaEnHonduras('2026-03-05T06:00:00Z')).toBe('2026-03-05')
    expect(diaEnHonduras('2026-03-05T05:59:59Z')).toBe('2026-03-04')
  })
  it('una fecha sin hora se deja tal cual', () => {
    expect(diaEnHonduras('2026-03-05')).toBe('2026-03-05')
  })
})

const ev = (created_at: string, enviada_el: string | null = null, estado = 'enviada') =>
  ({ employee_id: 'a', estado, periodo: '2026', created_at, enviada_el })

describe('las evaluaciones cuentan por el día de Honduras', () => {
  it('una creada a las 20:00 del 31 de mayo en Honduras es de mayo, no de junio', () => {
    const mayo = { desde: '2026-05-01', hasta: '2026-05-31' }
    // 2026-06-01T02:00Z = 31 de mayo, 20:00 en Honduras.
    expect(evaluacionesDelPeriodo([ev('2026-06-01T02:00:00Z')], mayo).enviada).toBe(1)
  })
  it('los días desde el envío usan el día de Honduras: enviada a las 20:00 del 1 de abril ya pasó los 30 días el 1 de mayo', () => {
    // 2026-04-02T02:00Z = 1 de abril, 20:00 en Honduras; 30 días justos todavía no cuentan.
    expect(evaluacionesSinFirmar([ev('2026-03-01T15:00:00Z', '2026-04-02T02:00:00Z')], '2026-05-01')).toBe(0)
    expect(evaluacionesSinFirmar([ev('2026-03-01T15:00:00Z', '2026-04-02T02:00:00Z')], '2026-05-02')).toBe(1)
  })
})
