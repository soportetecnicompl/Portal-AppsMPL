import { beforeEach, describe, expect, it, vi } from 'vitest'

const EMP = '11111111-1111-4111-8111-111111111111'

const m = vi.hoisted(() => ({
  canEdit: true,
  solicitar: vi.fn(),
  lectura: { data: [] as unknown[], error: null as { message: string } | null },
  consultas: [] as string[],
}))

vi.mock('@/lib/it-manager/guard', () => ({
  requireITManagerPerms: async () => ({
    email: 'it@mpl.hn',
    perms: { role: 'admin', canCreate: true, canEdit: m.canEdit, canDelete: true, canTicket: true },
    ambito: { tipo: 'una', empresaId: 'emp-mpl' },
  }),
}))
vi.mock('@/lib/empresas/cliente', () => ({
  clienteConAmbito: () => ({
    tabla: (nombre: string) => {
      m.consultas.push(nombre)
      const b: Record<string, unknown> = {}
      b.eq = () => b
      b.neq = () => b
      b.then = (ok: (r: unknown) => unknown) => Promise.resolve(m.lectura).then(ok)
      return b
    },
  }),
}))
vi.mock('./hoja-equipos-server', () => ({ solicitarHojaEquipos: (...a: unknown[]) => m.solicitar(...a) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

const { pedirHojaEquipos } = await import('./hoja-equipos-actions')

beforeEach(() => {
  m.canEdit = true
  m.solicitar.mockReset()
  m.solicitar.mockResolvedValue({ estado: 'solicitado', solicitudId: 's1' })
  m.lectura = { data: [{ id: 'a1', assigned_to_id: EMP }, { id: 'a2', assigned_to_id: EMP }], error: null }
  m.consultas = []
})

describe('pedirHojaEquipos', () => {
  it('sin canEdit: ok:false y no llama a nada', async () => {
    m.canEdit = false
    const r = await pedirHojaEquipos(EMP)
    expect(r.ok).toBe(false)
    expect(m.solicitar).not.toHaveBeenCalled()
    expect(m.consultas).toEqual([])
  })

  it('un id que no es uuid: ok:false y no llama a nada', async () => {
    const r = await pedirHojaEquipos('no-es-uuid')
    expect(r.ok).toBe(false)
    expect(m.solicitar).not.toHaveBeenCalled()
  })

  it('con permiso pide la hoja de todos los equipos asignados', async () => {
    const r = await pedirHojaEquipos(EMP)
    expect(r).toEqual({ ok: true, resultado: { estado: 'solicitado', solicitudId: 's1' } })
    expect(m.solicitar).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'it@mpl.hn' }), EMP, ['a1', 'a2'], { reenviar: false },
    )
  })

  it('reenviar se propaga', async () => {
    await pedirHojaEquipos(EMP, { reenviar: true })
    expect(m.solicitar).toHaveBeenCalledWith(expect.anything(), EMP, ['a1', 'a2'], { reenviar: true })
  })

  it('sin equipos asignados: ok:false con aviso y sin llamar', async () => {
    m.lectura = { data: [], error: null }
    const r = await pedirHojaEquipos(EMP)
    expect(r.ok).toBe(false)
    expect(m.solicitar).not.toHaveBeenCalled()
  })

  it('error al leer los equipos: ok:false', async () => {
    m.lectura = { data: [], error: { message: 'boom' } }
    expect((await pedirHojaEquipos(EMP)).ok).toBe(false)
    expect(m.solicitar).not.toHaveBeenCalled()
  })
})
