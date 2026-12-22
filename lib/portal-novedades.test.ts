import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  pendientes: 0 as number | Error,
  escalados: 0 as number | Error,
  rrhhLlamado: 0,
  itLlamado: 0,
}))

vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-12-15' }))
vi.mock('@/lib/rrhh/guard', () => ({
  requireRrhhPerms: async () => { m.rrhhLlamado++; return { email: 'a@mpl.hn' } },
  miColaboradorId: async () => 'emp-1',
}))
vi.mock('@/lib/rrhh/pendientes-server', () => ({
  contarPendientesDe: async () => { if (m.pendientes instanceof Error) throw m.pendientes; return m.pendientes },
}))
vi.mock('@/lib/it-manager/guard', () => ({
  requireITManagerPerms: async () => { m.itLlamado++; return { ambito: {} } },
}))
vi.mock('@/lib/empresas/cliente', () => ({
  clienteConAmbito: () => ({
    tabla: () => ({
      eq: async () => {
        if (m.escalados instanceof Error) throw m.escalados
        return { count: m.escalados }
      },
    }),
  }),
}))

const { novedadesPorPortal } = await import('./portal-novedades')

beforeEach(() => {
  m.pendientes = 0; m.escalados = 0; m.rrhhLlamado = 0; m.itLlamado = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('novedadesPorPortal', () => {
  it('un módulo sin novedades no aparece en el mapa', async () => {
    expect(await novedadesPorPortal(new Set(['rrhh', 'it-manager']))).toEqual({})
  })

  it('RRHH cuenta lo mismo que la campana', async () => {
    m.pendientes = 4
    expect(await novedadesPorPortal(new Set(['rrhh']))).toEqual({ rrhh: 4 })
  })

  it('IT Manager cuenta los tickets escalados', async () => {
    m.escalados = 2
    expect(await novedadesPorPortal(new Set(['it-manager']))).toEqual({ 'it-manager': 2 })
  })

  it('no consulta los módulos a los que la persona no tiene acceso', async () => {
    m.pendientes = 9; m.escalados = 9
    expect(await novedadesPorPortal(new Set(['reclamos']))).toEqual({})
    expect(m.rrhhLlamado).toBe(0)
    expect(m.itLlamado).toBe(0)
  })

  it('una señal que falla cuenta 0 y no tumba las demás ni el catálogo', async () => {
    m.pendientes = new Error('base caída'); m.escalados = 3
    expect(await novedadesPorPortal(new Set(['rrhh', 'it-manager']))).toEqual({ 'it-manager': 3 })
  })
})
