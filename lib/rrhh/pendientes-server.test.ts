import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/rrhh/solicitudes', () => ({ getSolicitudes: vi.fn() }))
vi.mock('@/lib/rrhh/incapacidades-server', () => ({ getIncapacidadesDe: vi.fn() }))
vi.mock('@/lib/rrhh/contratos-documento-server', () => ({ getContratosPendientesDeFirma: vi.fn() }))
vi.mock('@/lib/rrhh/autoevaluacion-server', () => ({ getMisAutoevaluaciones: vi.fn() }))
vi.mock('@/lib/rrhh/pulse/pulse-server', () => ({ getRondasPendientes: vi.fn() }))

import { getSolicitudes } from '@/lib/rrhh/solicitudes'
import { getIncapacidadesDe } from '@/lib/rrhh/incapacidades-server'
import { getContratosPendientesDeFirma } from '@/lib/rrhh/contratos-documento-server'
import { getMisAutoevaluaciones } from '@/lib/rrhh/autoevaluacion-server'
import { getRondasPendientes } from '@/lib/rrhh/pulse/pulse-server'
import { getMisPendientes } from './pendientes-server'

const ctx = { ambito: { tipo: 'todas' }, alcance: { tipo: 'todos' } } as never
const EMPLEADO = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getSolicitudes).mockResolvedValue([
    { id: 's1', estado: 'pendiente', tipo: 'vacaciones', desde: '2026-10-20', hasta: '2026-10-22' },
  ] as never)
  vi.mocked(getIncapacidadesDe).mockResolvedValue([
    { id: 'i1', estado: 'reportada', desde: '2026-10-10', hasta: '2026-10-12' },
  ] as never)
  vi.mocked(getContratosPendientesDeFirma).mockResolvedValue([])
  vi.mocked(getMisAutoevaluaciones).mockResolvedValue({
    abiertas: [
      { evaluacionId: 'e1', periodo: '2026-S1', enviada: true },
      { evaluacionId: 'e2', periodo: '2026-S2', enviada: false },
    ],
  } as never)
  vi.mocked(getRondasPendientes).mockResolvedValue([
    { ronda: { id: 'r1', nombre: 'Clima', cierra: '2026-10-20' } },
  ] as never)
})

describe('getMisPendientes', () => {
  it('arma los pendientes con las mismas reglas del Inicio', async () => {
    const r = await getMisPendientes(ctx, EMPLEADO, '2026-10-16')
    expect(r).toHaveLength(4)
    expect(r.map(p => p.clave)).toEqual(expect.arrayContaining([
      'solicitud:s1', 'incapacidad:i1', 'autoevaluacion:e2', 'pulse:r1',
    ]))
  })

  it('si el Pulse falla, devuelve el resto y registra el error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(getRondasPendientes).mockRejectedValue(new Error('sin migración'))
    const r = await getMisPendientes(ctx, EMPLEADO, '2026-10-16')
    expect(r.some(p => p.clave.startsWith('pulse:'))).toBe(false)
    expect(r).toHaveLength(3)
    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})
