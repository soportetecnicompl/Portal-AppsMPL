import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doble } from '@/lib/rrhh/tramites/doble-supabase'

/** Acción aplicarPlantilla: permiso, ámbito y normalización de entradas; la lógica vive en aplicar-server. */

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const G = 'rrhh_plantillas_gestores'

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  consolidado: false,
  revalidar: vi.fn(),
  aplicar: vi.fn(),
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('@/lib/rrhh/tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => m.revalidar(...a) }))
vi.mock('@/lib/rrhh/guard', async () => {
  const { buildPerms } = await import('@/lib/rrhh/permissions')
  const { alcanceTodos } = await import('@/lib/rrhh/alcance')
  const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'admin@mpl.hn',
      perms: buildPerms(m.rol as never),
      alcance: alcanceTodos(),
      ambito: m.consolidado ? ambitoVarias([MPL, AISA]) : ambitoUna(MPL),
    }),
  }
})
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: vi.fn(), getPortalUsers: vi.fn() }))
vi.mock('./aplicar-server', () => ({
  MAX_PERSONAS_POR_PEDIDO: 50,
  aplicarAPersonas: (...a: unknown[]) => m.aplicar(...a),
}))

const { aplicarPlantilla } = await import('./aplicar-actions')

const SIN_PERMISO = 'No tienes permiso para gestionar plantillas'
const CONSOLIDADO = 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'
const RESULTADOS = [{ employeeId: 'e1', nombre: 'Ana', estado: 'solicitado' as const }]

beforeEach(() => {
  m.rol = 'admin_rrhh'
  m.consolidado = false
  m.revalidar.mockReset()
  m.aplicar.mockReset()
  m.aplicar.mockResolvedValue({ ok: true, resultados: RESULTADOS })
  doble.reiniciar()
})

describe('aplicarPlantilla', () => {
  it('sin permiso de gestor devuelve la negativa y no aplica', async () => {
    m.rol = 'analista_rrhh'
    doble.lecturas.set(G, { data: [], error: null })
    expect(await aplicarPlantilla({ tipo: 'texto', codigo: 'a' }, ['e1'])).toEqual({ ok: false, error: SIN_PERMISO })
    expect(m.aplicar).not.toHaveBeenCalled()
    expect(m.revalidar).not.toHaveBeenCalled()
  })

  it('en el consolidado devuelve el motivo estándar y no aplica', async () => {
    m.consolidado = true
    expect(await aplicarPlantilla({ tipo: 'texto', codigo: 'a' }, ['e1'])).toEqual({ ok: false, error: CONSOLIDADO })
    expect(m.aplicar).not.toHaveBeenCalled()
  })

  it.each([
    ['null', null],
    ['no objeto', 'texto'],
    ['tipo desconocido', { tipo: 'x' }],
    ['texto sin codigo', { tipo: 'texto' }],
    ['codigo no string', { tipo: 'texto', codigo: 5 }],
    ['codigo vacío', { tipo: 'texto', codigo: '' }],
    ['pdf sin plantillaId', { tipo: 'pdf' }],
    ['plantillaId no string', { tipo: 'pdf', plantillaId: 7 }],
  ])('origen mal formado (%s) falla sin aplicar', async (_n, origen) => {
    const r = await aplicarPlantilla(origen, ['e1'])
    expect(r.ok).toBe(false)
    expect(m.aplicar).not.toHaveBeenCalled()
  })

  it.each([
    ['no array', 'e1'],
    ['null', null],
    ['con no-string', ['e1', 2]],
    ['con vacío', ['e1', '']],
  ])('employeeIds inválido (%s) falla sin aplicar', async (_n, ids) => {
    const r = await aplicarPlantilla({ tipo: 'texto', codigo: 'a' }, ids)
    expect(r.ok).toBe(false)
    expect(m.aplicar).not.toHaveBeenCalled()
  })

  it('entradas válidas: aplica con el origen normalizado, devuelve el resultado y revalida', async () => {
    const r = await aplicarPlantilla({ tipo: 'texto', codigo: 'a', extra: 'x' }, ['e1', 'e2'])
    expect(r).toEqual({ ok: true, resultados: RESULTADOS })
    expect(m.aplicar).toHaveBeenCalledTimes(1)
    const [ctx, origen, ids] = m.aplicar.mock.calls[0]
    expect(ctx.ambito).toBeDefined()
    expect(origen).toEqual({ tipo: 'texto', codigo: 'a' })
    expect(ids).toEqual(['e1', 'e2'])
    expect(m.revalidar).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('origen pdf se normaliza a tipo y plantillaId', async () => {
    await aplicarPlantilla({ tipo: 'pdf', plantillaId: 'p1', otro: 1 }, ['e1'])
    expect(m.aplicar.mock.calls[0][1]).toEqual({ tipo: 'pdf', plantillaId: 'p1' })
  })

  it('devuelve el fallo de aplicarAPersonas tal cual', async () => {
    m.aplicar.mockResolvedValue({ ok: false, error: 'Elegí entre 1 y 50 personas' })
    expect(await aplicarPlantilla({ tipo: 'texto', codigo: 'a' }, [])).toEqual({ ok: false, error: 'Elegí entre 1 y 50 personas' })
  })

  it('si aplicarAPersonas lanza, devuelve un error en español', async () => {
    m.aplicar.mockRejectedValue(new Error('boom'))
    const r = await aplicarPlantilla({ tipo: 'texto', codigo: 'a' }, ['e1'])
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/No se pudo/)
  })
})
