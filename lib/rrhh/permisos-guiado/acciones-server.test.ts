import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  leerMandoCon: vi.fn(), getAristasMando: vi.fn(), miColaboradorId: vi.fn(),
}))
vi.mock('./etapas-server', () => ({ leerMandoCon: (...a: unknown[]) => m.leerMandoCon(...a) }))
vi.mock('@/lib/rrhh/guard', () => ({
  getAristasMando: () => m.getAristasMando(),
  miColaboradorId: (e: string) => m.miColaboradorId(e),
}))

import { ambitoUna } from '@/lib/empresas/ambito'
import { accionesDeSolicitudes, leerMandos } from './acciones-server'

const ANA = '0c9a7d52-3b1e-4f68-a2d4-7e5c1b9f8a60'
const BETO = '1d8b6e41-2c0f-4a57-b3c5-6f4d0a8e7b51'
const JEFA = '2e9c7f52-3d1a-4b68-a4c6-7f5e2c0a9b62'
const S1 = '5b1f6c3e-8d2a-4e7b-9c41-2a6d8e0f1b37'
const S2 = '6c2a7d4f-9e3b-4f8c-8d52-3b7e9f1a2c48'
const S3 = '7d3b8e5a-0f4c-4a9d-9e63-4c8f0a2b3d59'
const S4 = '8e4c9f6b-1a5d-4b0e-8f74-5d9a1b3c4e60'
const AMBITO = ambitoUna('3a2b1c0d-4e5f-4a6b-8c7d-9e0f1a2b3c4d')
const ARISTAS = [{ id: ANA, jefe_id: JEFA }, { id: BETO, jefe_id: JEFA }]
const ctx = {
  email: 'jefa@mpl.hn', ambito: AMBITO,
  perms: { role: 'jefatura' as const, canApprove: true },
}
const HOY = '2026-10-22'

const fila = (id: string, employee_id: string, extra: Record<string, unknown> = {}) => ({
  id, employee_id, tipo: 'vacaciones', estado: 'pendiente' as const, flujo: 2, desde: '2026-11-02',
  solicitante_email: 'ana@mpl.hn', jefe_aprobo_email: null, ...extra,
})

let consola: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  consola?.mockRestore()
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
  m.getAristasMando.mockReset().mockResolvedValue(ARISTAS)
  m.miColaboradorId.mockReset().mockResolvedValue(JEFA)
  m.leerMandoCon.mockReset().mockResolvedValue({ jefeVigente: true, enCadenaDeMando: true })
})

describe('accionesDeSolicitudes', () => {
  it('lee la cadena una vez por persona y solo para las guiadas en la etapa del jefe', async () => {
    const r = await accionesDeSolicitudes(ctx, [
      fila(S1, ANA),
      fila(S2, ANA, { tipo: 'home_office' }),
      fila(S3, BETO, { flujo: 1 }),
      fila(S4, BETO, { estado: 'pendiente_rrhh', jefe_aprobo_email: 'otra@mpl.hn' }),
    ], HOY)
    expect(m.leerMandoCon).toHaveBeenCalledTimes(1)
    expect(m.leerMandoCon).toHaveBeenCalledWith({ aristas: ARISTAS, actorId: JEFA }, AMBITO, ANA)
    expect(r.incompleto).toBe(false)
    expect(r.porId[S1]).toEqual({ acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: null })
    expect(r.porId[S2]).toEqual({ acciones: ['aprobar_jefe', 'rechazar'], sueldoAlAprobar: 'proponer' })
    expect(r.porId[S3]).toBeUndefined()
  })

  it('si la cadena de una persona no se puede leer, sus filas quedan sin la etapa del jefe y se avisa', async () => {
    m.leerMandoCon.mockImplementation(async (_b: unknown, _a: unknown, id: string) => {
      if (id === ANA) throw new Error('lectura fallida con datos')
      return { jefeVigente: true, enCadenaDeMando: true }
    })
    const r = await accionesDeSolicitudes(ctx, [fila(S1, ANA), fila(S2, BETO)], HOY)
    expect(r.incompleto).toBe(true)
    expect(r.porId[S1]).toBeUndefined()
    expect(r.porId[S2]?.acciones).toEqual(['aprobar_jefe', 'rechazar'])
    // Se registra con un mensaje fijo, sin el error ni datos de la persona.
    expect(consola).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(consola.mock.calls)).not.toMatch(/lectura fallida|0c9a7d52/)
  })

  it('una persona fuera del ámbito (null) no da acciones ni cuenta como error', async () => {
    m.leerMandoCon.mockResolvedValue(null)
    const r = await accionesDeSolicitudes(ctx, [fila(S1, ANA)], HOY)
    expect(r).toEqual({ porId: {}, incompleto: false })
  })
})

describe('leerMandos', () => {
  it('sin personas no lee nada', async () => {
    expect(await leerMandos(ctx, [])).toEqual({ mandos: new Map(), incompleto: false })
    expect(m.leerMandoCon).not.toHaveBeenCalled()
    expect(m.getAristasMando).not.toHaveBeenCalled()
  })

  it('el organigrama y la ficha del actor se leen UNA vez para todas las personas', async () => {
    const r = await leerMandos(ctx, [ANA, BETO, ANA])
    expect(m.getAristasMando).toHaveBeenCalledTimes(1)
    expect(m.miColaboradorId).toHaveBeenCalledTimes(1)
    expect(m.miColaboradorId).toHaveBeenCalledWith('jefa@mpl.hn')
    expect(m.leerMandoCon).toHaveBeenCalledTimes(2)
    expect(r.mandos.size).toBe(2)
  })

  it('si el organigrama no se puede leer, nadie tiene cadena y queda incompleto', async () => {
    m.getAristasMando.mockRejectedValue(new Error('padrón'))
    expect(await leerMandos(ctx, [ANA])).toEqual({ mandos: new Map(), incompleto: true })
    expect(m.leerMandoCon).not.toHaveBeenCalled()
  })
})
