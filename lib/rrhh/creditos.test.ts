import { describe, expect, it } from 'vitest'
import { estadoInicial, puedeRegistrarCreditos, puedeResolverEste, validarCredito } from './creditos'

const HOY = '2026-12-29'
const D = { employeeId: 'ana', fecha: '2026-12-20', dias: 1.5, horas: 12, motivo: 'Inventario' }

describe('quién puede qué', () => {
  it('registran RRHH y la jefatura; analista, auditor y colaborador no', () => {
    expect((['admin_rrhh', 'jefatura', 'analista_rrhh', 'auditor', 'colaborador'] as const).filter(puedeRegistrarCreditos))
      .toEqual(['admin_rrhh', 'jefatura'])
  })
  it('solo RRHH para otra persona suma de una vez', () => {
    expect(estadoInicial('admin_rrhh', 'yo', 'ana')).toBe('aprobada')
    expect(estadoInicial('admin_rrhh', null, 'ana')).toBe('aprobada')
    expect(estadoInicial('admin_rrhh', 'yo', 'yo')).toBe('pendiente')
    expect(estadoInicial('jefatura', 'yo', 'ana')).toBe('pendiente')
  })
  it('nadie resuelve los suyos', () => {
    expect(puedeResolverEste('admin_rrhh', 'yo', 'ana')).toBe(true)
    expect(puedeResolverEste('admin_rrhh', 'yo', 'yo')).toBe(false)
    expect(puedeResolverEste('jefatura', 'yo', 'ana')).toBe(false)
  })
})

describe('validarCredito', () => {
  it('acepta medios días, la fecha de hoy y sin horas', () => {
    expect(validarCredito({ ...D, fecha: HOY, dias: 0.5, horas: null }, HOY, '2026-01-01')).toBeNull()
  })
  it.each([
    [{ fecha: '' }, /Elegí la fecha/], [{ fecha: '2026-02-30' }, /Elegí la fecha/], [{ fecha: '2026-12-30' }, /futura/],
    [{ fecha: '2025-12-31' }, /anterior al ingreso/], [{ dias: 0 }, /medio en medio/], [{ dias: 1.25 }, /medio en medio/],
    [{ dias: 30.5 }, /medio en medio/], [{ dias: NaN }, /medio en medio/], [{ horas: 0 }, /horas/], [{ motivo: '  ' }, /qué se compensa/],
  ])('rechaza %o', (cambio, mensaje) => {
    expect(validarCredito({ ...D, ...cambio }, HOY, '2026-01-01')).toMatch(mensaje)
  })
})
