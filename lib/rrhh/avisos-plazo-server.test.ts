import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * El job diario de avisos de plazo, ejecutado contra dobles de la base, del cliente con ámbito y del
 * envío: qué destinatarios resuelve (por empresa y carril), qué reserva y qué manda.
 */

const m = vi.hoisted(() => ({
  procesos: vi.fn(),
  correo: vi.fn(),
  reservar: vi.fn(),
  escribir: vi.fn(),
  borrar: vi.fn(),
  eqs: [] as [string, string, string][],
  filas: {} as Record<string, unknown[]>,
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/correo', () => ({ enviarCorreo: m.correo }))
vi.mock('@/lib/empresas/queries', () => ({ getEmpresas: async () => [] }))
vi.mock('./saldo-server', () => ({ getSaldosDelPadron: vi.fn() }))
vi.mock('./procesos-server', () => ({ getProcesos: m.procesos }))
vi.mock('@/lib/empresas/cliente', () => ({
  clienteConAmbito: () => ({
    insertarEnEmpresa: m.reservar, escribir: m.escribir, borrar: m.borrar, tabla: vi.fn(),
  }),
}))
vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: (tabla: string) => {
      const q = {
        select: () => q,
        eq: (c: string, v: string) => { m.eqs.push([tabla, c, v]); return q },
        then: (res: (r: unknown) => unknown) => res({ data: m.filas[tabla] ?? [], error: null }),
      }
      return q
    },
  }),
}))

import { ambitoUna } from '@/lib/empresas/ambito'
import { correrAvisosDePlazoDeProcesos } from './avisos-server'

const proceso = (extra: Record<string, unknown> = {}) => ({
  id: 'p1', empresa_id: 'e1', employee_id: 'emp1', tipo: 'onboarding', estadoReal: 'abierto',
  colaborador: 'Ana Pérez', fecha_objetivo: '2026-09-12', diasRestantes: 2,
  faltan: { rrhh: 0, it: 2 }, ...extra,
})

beforeEach(() => {
  m.eqs.length = 0
  for (const f of [m.procesos, m.correo, m.reservar, m.escribir, m.borrar]) f.mockReset()
  m.procesos.mockResolvedValue([proceso()])
  m.correo.mockResolvedValue({ ok: true })
  m.reservar.mockResolvedValue({ error: null, data: [] })
  m.escribir.mockResolvedValue(null)
  m.borrar.mockResolvedValue(null)
  m.filas = {
    user_portal_access: [
      { user_id: 'u1', role: 'tecnico' }, { user_id: 'u2', role: 'tecnico' }, { user_id: 'u3', role: 'admin_rrhh' },
    ],
    portal_users: [
      { id: 'u1', email: 'it1@mpl.hn', active: true, is_super_admin: false },
      { id: 'u2', email: 'it2@mpl.hn', active: true, is_super_admin: false },
      { id: 'u3', email: 'rrhh@mpl.hn', active: true, is_super_admin: false },
    ],
    user_empresa_access: [
      { user_id: 'u1', empresa_id: 'e1' }, { user_id: 'u2', empresa_id: 'e2' }, { user_id: 'u3', empresa_id: 'e1' },
    ],
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const correr = () => correrAvisosDePlazoDeProcesos('2026-09-10', ambitoUna('e1'))

describe('correrAvisosDePlazoDeProcesos', () => {
  it('avisa al carril de IT: solo quien tiene el rol de IT y acceso a la empresa del proceso', async () => {
    const r = await correr()
    expect(m.eqs).toContainEqual(['user_portal_access', 'portal_id', 'it-manager'])
    expect(m.correo).toHaveBeenCalledTimes(1)
    expect(m.correo.mock.calls[0]![0]).toMatchObject({ to: 'it1@mpl.hn' })
    expect(r).toMatchObject({ enviados: 1, yaAvisados: 0, evaluados: 1, fallidos: [] })
  })

  it('reserva con la empresa y la persona del proceso, antes de enviar', async () => {
    await correr()
    expect(m.reservar).toHaveBeenCalledWith('rrhh_avisos_enviados', 'e1', expect.objectContaining({
      clave: 'proceso:p1:proceso_ingreso_pendiente:it:2026-09-10', employee_id: 'emp1',
    }))
    expect(m.reservar.mock.invocationCallOrder[0]).toBeLessThan(m.correo.mock.invocationCallOrder[0]!)
    expect(m.escribir).toHaveBeenCalled() // confirmar
  })

  it('el día del ingreso avisa a cada carril con pendientes, cada uno a su portal', async () => {
    m.procesos.mockResolvedValue([proceso({ diasRestantes: 0, faltan: { rrhh: 1, it: 1 } })])
    await correr()
    expect(m.eqs).toContainEqual(['user_portal_access', 'portal_id', 'rrhh'])
    expect(m.eqs).toContainEqual(['user_portal_access', 'portal_id', 'it-manager'])
    expect(m.correo.mock.calls.map(c => c[0].to).sort()).toEqual(['it1@mpl.hn', 'rrhh@mpl.hn'])
  })

  it('ya reservado hoy: no envía', async () => {
    m.reservar.mockResolvedValue({ error: 'dup', codigo: '23505', data: [] })
    const r = await correr()
    expect(m.correo).not.toHaveBeenCalled()
    expect(r.yaAvisados).toBe(1)
  })

  it('si el envío falla a todos, libera la reserva y lo reporta sin nombres', async () => {
    m.correo.mockResolvedValue({ error: 'x' })
    const r = await correr()
    expect(m.borrar).toHaveBeenCalled()
    expect(r.enviados).toBe(0)
    expect(r.fallidos).toEqual([{ tipo: 'proceso_ingreso_pendiente', carril: 'it', clase: 'envio' }])
    expect(JSON.stringify(r)).not.toContain('Ana')
  })

  it('sin nadie con el rol en esa empresa: no reserva ni envía', async () => {
    m.filas.user_empresa_access = []
    const r = await correr()
    expect(m.reservar).not.toHaveBeenCalled()
    expect(m.correo).not.toHaveBeenCalled()
    expect(r.fallidos[0]).toMatchObject({ clase: 'sin-destinatarios' })
  })

  it('ignora bajas, vencidos, lejanos y cerrados', async () => {
    m.procesos.mockResolvedValue([
      proceso({ tipo: 'offboarding' }), proceso({ diasRestantes: -1 }), proceso({ diasRestantes: 9 }),
      proceso({ estadoReal: 'completado' }),
    ])
    const r = await correr()
    expect(m.correo).not.toHaveBeenCalled()
    expect(r.evaluados).toBe(3)
  })
})
