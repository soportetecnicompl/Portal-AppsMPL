import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doble, MAX_FILAS_DOBLE } from '../pulse/doble-supabase'

/**
 * La etapa del jefe en los pendientes (NOTA M1 del ledger): las guiadas en `pendiente` que ESTE actor
 * puede resolver, con la misma regla que `aprobarComoJefe` (`puedeResolverEtapa`).
 */

const ANA = '11111111-1111-4111-8111-111111111111'
const BETO = '22222222-2222-4222-8222-222222222222'
const S1 = 'a1111111-1111-4111-8111-111111111111'
const S2 = 'a2222222-2222-4222-8222-222222222222'

const m = vi.hoisted(() => ({ leerMandos: vi.fn() }))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({}))
vi.mock('./acciones-server', () => ({ leerMandos: (...a: unknown[]) => m.leerMandos(...a) }))

const { leerFilasEtapaJefe, porConfirmar, comoPorResolver } = await import('./pendientes')
const { alcanceTodos, alcanceEquipo } = await import('@/lib/rrhh/alcance')
const { ambitoUna } = await import('@/lib/empresas/ambito')

const AMBITO = ambitoUna('emp-mpl')
const JEFA = { email: 'jefa@mpl.hn', role: 'jefatura' as const, canApprove: true }
const ctx = { email: JEFA.email, ambito: AMBITO, alcance: alcanceEquipo([ANA, BETO]), perms: JEFA }

const pendiente = (id: string, employee_id = ANA) => ({
  id, employee_id, tipo: 'vacaciones', estado: 'pendiente' as const, flujo: 2, desde: '2026-11-02',
  hasta: '2026-11-04', solicitante_email: 'ana@mpl.hn', jefe_aprobo_email: null,
  sueldo_confirmado: null, created_at: '2026-10-20T15:00:00Z',
})
const nombres = new Map([[ANA, { nombre: 'Ana Pérez' }], [BETO, { nombre: 'Beto Díaz' }]])

beforeEach(() => {
  doble.reiniciar()
  m.leerMandos.mockReset().mockResolvedValue({
    mandos: new Map([[ANA, { jefeVigente: true, enCadenaDeMando: true }]]), incompleto: false,
  })
})

describe('leerFilasEtapaJefe', () => {
  it('lee solo flujo 2 en pendiente, con el alcance, y la cadena de cada persona', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [pendiente(S1), pendiente(S2, BETO)], error: null })
    const r = await leerFilasEtapaJefe(ctx)
    expect(r.filas.map(f => f.id)).toEqual([S1, S2])
    const filtros = doble.de('rrhh_solicitudes', 'select')[0]!.filtros
    expect(filtros).toEqual(expect.arrayContaining(['eq:flujo=2', 'eq:estado=pendiente', 'eq:empresa_id=emp-mpl', `in:employee_id=[${ANA}|${BETO}]`]))
    expect(m.leerMandos).toHaveBeenCalledWith(ctx, [ANA, BETO])
  })

  it('sin filas no lee la cadena', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [], error: null })
    expect((await leerFilasEtapaJefe(ctx)).filas).toEqual([])
    expect(m.leerMandos).not.toHaveBeenCalled()
  })

  it('falla cerrado con su propio mensaje: lectura con error o al tope de filas', async () => {
    const MENSAJE = 'No se pudieron leer las solicitudes por aprobar como jefe.'
    doble.lecturas.set('rrhh_solicitudes', { data: null, error: { message: 'secreto de la base' } })
    await expect(leerFilasEtapaJefe(ctx)).rejects.toThrow(MENSAJE)

    doble.lecturas.set('rrhh_solicitudes', {
      data: Array.from({ length: MAX_FILAS_DOBLE }, (_, i) => pendiente(`${i}`)), error: null,
    })
    await expect(leerFilasEtapaJefe(ctx)).rejects.toThrow(MENSAJE)
  })

  it('una cadena sin comprobar degrada por fila: las demás cuentan y se marca incompleto', async () => {
    doble.lecturas.set('rrhh_solicitudes', { data: [pendiente(S1), pendiente(S2, BETO)], error: null })
    const mandos = new Map([[ANA, { jefeVigente: true, enCadenaDeMando: true }]])
    m.leerMandos.mockResolvedValue({ mandos, incompleto: true })
    const r = await leerFilasEtapaJefe(ctx)
    expect(r.incompleto).toBe(true)
    expect(porConfirmar({ filas: r.filas, actor: JEFA, alcance: alcanceTodos(), nombres, mandos: r.mandos })
      .map(x => x.fila.id)).toEqual([S1])
  })
})

describe('porConfirmar con la etapa del jefe', () => {
  it('cuenta la pendiente si el actor está en la cadena, y no sin cadena ni fuera de ella', () => {
    const filas = [pendiente(S1), pendiente(S2, BETO)]
    const mandos = new Map([
      [ANA, { jefeVigente: true, enCadenaDeMando: true }],
      [BETO, { jefeVigente: true, enCadenaDeMando: false }],
    ])
    const r = porConfirmar({ filas, actor: JEFA, alcance: alcanceTodos(), nombres, mandos })
    expect(r.map(x => x.fila.id)).toEqual([S1])
    expect(porConfirmar({ filas, actor: JEFA, alcance: alcanceTodos(), nombres })).toEqual([])
    expect(comoPorResolver(r[0]!)).toMatchObject({ etiqueta: 'Solicitud por resolver', persona: 'Ana Pérez' })
  })
})
