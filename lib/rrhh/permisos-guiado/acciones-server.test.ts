import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ leerMando: vi.fn() }))
vi.mock('./etapas-server', () => ({ leerMando: (...a: unknown[]) => m.leerMando(...a) }))

import { ambitoUna } from '@/lib/empresas/ambito'
import { accionesDeSolicitudes, leerMandos } from './acciones-server'

const ANA = '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60'
const BETO = '1d8b6e41-2c0f-4a57-b3c5-6f4d0a8e7b51'
const S1 = '5b1f6c3e-8d2a-4e7b-9c41-2a6d8e0f1b37'
const S2 = '6c2a7d4f-9e3b-4f8c-8d52-3b7e9f1a2c48'
const S3 = '7d3b8e5a-0f4c-4a9d-9e63-4c8f0a2b3d59'
const S4 = '8e4c9f6b-1a5d-4b0e-8f74-5d9a1b3c4e60'
const AMBITO = ambitoUna('3a2b1c0d-4e5f-4a6b-8c7d-9e0f1a2b3c4d')
const ctx = {
  email: 'jefa@mpl.hn', ambito: AMBITO,
  perms: { role: 'jefatura' as const, canApprove: true },
}
const HOY = '2026-10-22'

const fila = (id: string, employee_id: string, extra: Record<string, unknown> = {}) => ({
  id, employee_id, tipo: 'vacaciones', estado: 'pendiente' as const, flujo: 2, desde: '2026-11-02',
  solicitante_email: 'ana@mpl.hn', jefe_aprobo_email: null, ...extra,
})

beforeEach(() => {
  m.leerMando.mockReset().mockResolvedValue({ jefeVigente: true, enCadenaDeMando: true })
})

describe('accionesDeSolicitudes', () => {
  it('lee la cadena una vez por persona y solo para las guiadas en la etapa del jefe', async () => {
    const r = await accionesDeSolicitudes(ctx, [
      fila(S1, ANA),
      fila(S2, ANA, { tipo: 'home_office' }),
      fila(S3, BETO, { flujo: 1 }),
      fila(S4, BETO, { estado: 'pendiente_rrhh', jefe_aprobo_email: 'otra@mpl.hn' }),
    ], HOY)
    expect(m.leerMando).toHaveBeenCalledTimes(1)
    expect(m.leerMando).toHaveBeenCalledWith(AMBITO, ANA, 'jefa@mpl.hn')
    expect(r.incompleto).toBe(false)
    expect(r.porId[S1]).toEqual({ acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: null })
    expect(r.porId[S2]).toEqual({ acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: 'proponer' })
    expect(r.porId[S3]).toBeUndefined()
  })

  it('si la cadena de una persona no se puede leer, sus filas quedan sin la etapa del jefe y se avisa', async () => {
    m.leerMando.mockImplementation(async (_a: unknown, id: string) => {
      if (id === ANA) throw new Error('lectura fallida')
      return { jefeVigente: true, enCadenaDeMando: true }
    })
    const r = await accionesDeSolicitudes(ctx, [fila(S1, ANA), fila(S2, BETO)], HOY)
    expect(r.incompleto).toBe(true)
    expect(r.porId[S1]).toBeUndefined()
    expect(r.porId[S2]?.acciones).toEqual(['aprobar_jefe', 'rechazar'])
  })

  it('una persona fuera del ámbito (null) no da acciones ni cuenta como error', async () => {
    m.leerMando.mockResolvedValue(null)
    const r = await accionesDeSolicitudes(ctx, [fila(S1, ANA)], HOY)
    expect(r).toEqual({ porId: {}, incompleto: false })
  })
})

describe('leerMandos', () => {
  it('sin personas no lee nada', async () => {
    expect(await leerMandos(ctx, [])).toEqual({ mandos: new Map(), incompleto: false })
    expect(m.leerMando).not.toHaveBeenCalled()
  })
})
