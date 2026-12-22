import { describe, it, expect } from 'vitest'
import { coincidenciasDe, diasEsperando, porResolverDelEquipo, saldoTrasAprobar, textoCoincidencias, type FilaEquipo } from './por-resolver-equipo'
import type { AccionesSolicitud } from './permisos-guiado/acciones'

const fila = (id: string, o: Partial<FilaEquipo> = {}): FilaEquipo => ({
  id, tipo: 'vacaciones', estado: 'pendiente', flujo: 2, desde: '2026-12-20', hasta: '2026-12-24',
  dias_habiles: 3, created_at: '2026-12-10T12:00:00Z', colaborador: 'Ana', ...o,
})
const jefe: AccionesSolicitud = { acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: null }

describe('diasEsperando', () => {
  it('cuenta días enteros desde la fecha de creación', () => {
    expect(diasEsperando('2026-12-10T12:00:00Z', '2026-12-15')).toBe(5)
    expect(diasEsperando('2026-12-15T23:59:00Z', '2026-12-15')).toBe(0)
  })
  it('una fecha rara o futura no da un número negativo ni NaN', () => {
    expect(diasEsperando('?', '2026-12-15')).toBe(0)
    expect(diasEsperando('2026-12-20T00:00:00Z', '2026-12-15')).toBe(0)
  })
})

describe('porResolverDelEquipo', () => {
  it('solo trae las que esta persona puede aprobar como jefe', () => {
    const r = porResolverDelEquipo(
      [fila('a'), fila('b')],
      { a: jefe },
      '2026-12-15',
    )
    expect(r.items.map(i => i.solicitud.id)).toEqual(['a'])
  })

  it('la más vieja primero', () => {
    const r = porResolverDelEquipo(
      [fila('nueva', { created_at: '2026-12-14T12:00:00Z' }), fila('vieja', { created_at: '2026-12-01T12:00:00Z' })],
      { nueva: jefe, vieja: jefe },
      '2026-12-15',
    )
    expect(r.items.map(i => i.solicitud.id)).toEqual(['vieja', 'nueva'])
  })

  it('dice si al aprobar pasa a RRHH: la vacación sí, la diligencia queda resuelta con la jefatura', () => {
    const r = porResolverDelEquipo(
      [fila('v'), fila('d', { tipo: 'diligencia_personal' })],
      { v: jefe, d: jefe },
      '2026-12-15',
    )
    expect(r.items.find(i => i.solicitud.id === 'v')!.pasaARrhh).toBe(true)
    expect(r.items.find(i => i.solicitud.id === 'd')!.pasaARrhh).toBe(false)
  })

  it('las de una sola etapa no llevan botones: se cuentan para mandar a la bandeja', () => {
    const r = porResolverDelEquipo([fila('x', { flujo: 1 }), fila('y', { flujo: 1 })], {}, '2026-12-15')
    expect(r.items).toEqual([])
    expect(r.enBandeja).toBe(2)
  })

  it('una que ya no está pendiente no aparece, aunque traiga acciones', () => {
    const r = porResolverDelEquipo([fila('a', { estado: 'pendiente_rrhh' })], { a: jefe }, '2026-12-15')
    expect(r.items).toEqual([])
    expect(r.enBandeja).toBe(0)
  })

  it('una guiada que no puede aprobar (la propia, sin cadena) no cuenta ni como bandeja', () => {
    const r = porResolverDelEquipo([fila('a')], {}, '2026-12-15')
    expect(r).toEqual({ items: [], enBandeja: 0 })
  })
})

describe('coincidenciasDe', () => {
  const aus = (employee_id: string, fecha: string, colaborador: string) => ({ employee_id, fecha, colaborador })
  const s = { employee_id: 'yo', desde: '2026-12-20', hasta: '2026-12-24' }

  it('nombra a quien falta dentro del rango, una sola vez y en orden', () => {
    expect(coincidenciasDe(s, [
      aus('b', '2026-12-21', 'Luis'), aus('a', '2026-12-22', 'Ana'), aus('a', '2026-12-23', 'Ana'),
    ])).toEqual(['Ana', 'Luis'])
  })
  it('no cuenta fuera del rango ni a la propia persona', () => {
    expect(coincidenciasDe(s, [
      aus('a', '2026-12-19', 'Ana'), aus('a', '2026-12-25', 'Ana'), aus('yo', '2026-12-21', 'Yo'),
    ])).toEqual([])
  })
  it('incluye los extremos del rango', () => {
    expect(coincidenciasDe(s, [aus('a', '2026-12-20', 'Ana'), aus('b', '2026-12-24', 'Luis')])).toEqual(['Ana', 'Luis'])
  })
})

describe('textoCoincidencias', () => {
  it('se redacta según cuántas son', () => {
    expect(textoCoincidencias([])).toBe('')
    expect(textoCoincidencias(['Ana'])).toBe('Coincide con Ana')
    expect(textoCoincidencias(['Ana', 'Luis'])).toBe('Coincide con Ana y Luis')
    expect(textoCoincidencias(['Ana', 'Luis', 'Eva', 'Rosa'])).toBe('Coincide con Ana, Luis y 2 más')
  })
})

describe('saldoTrasAprobar', () => {
  it('resta los días al saldo y puede quedar negativo', () => {
    expect(saldoTrasAprobar(10, 3)).toBe(7)
    expect(saldoTrasAprobar(2, 5)).toBe(-3)
  })
  it('sin saldo o sin días no inventa un número', () => {
    expect(saldoTrasAprobar(null, 3)).toBeNull()
    expect(saldoTrasAprobar(10, null)).toBeNull()
  })
})
