import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  falloGuard: null as Error | null,
  buscarEnRrhh: vi.fn(),
}))
const AMBITO = { tipo: 'una', empresaId: 'e1' }
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => {
    if (m.falloGuard) throw m.falloGuard
    return {
      email: 'rrhh@mpl.hn', perms: { role: 'analista_rrhh', canSeeCompensation: true },
      alcance: { tipo: 'todos' }, ambito: AMBITO, empresas: [], puedeVerConsolidado: false,
    }
  },
  miColaboradorId: async () => '66666666-6666-4666-8666-666666666666',
}))
vi.mock('./buscador-server', () => ({ buscarEnRrhh: m.buscarEnRrhh }))

const { buscarRrhh } = await import('./buscador-actions')
const VACIOS = { pantallas: [], personas: [], solicitudes: [] }

beforeEach(() => {
  m.falloGuard = null
  m.buscarEnRrhh.mockReset()
  m.buscarEnRrhh.mockResolvedValue(VACIOS)
})

describe('buscarRrhh', () => {
  it('con menos de 2 caracteres no busca', async () => {
    expect(await buscarRrhh('a')).toEqual({ ok: true, resultados: VACIOS })
    expect(m.buscarEnRrhh).not.toHaveBeenCalled()
  })

  it('rechaza lo que no es texto', async () => {
    expect((await buscarRrhh({ q: 'x' })).ok).toBe(false)
    expect((await buscarRrhh(42)).ok).toBe(false)
    expect(m.buscarEnRrhh).not.toHaveBeenCalled()
  })

  it('sin acceso no busca', async () => {
    m.falloGuard = new m.ErrorRrhh('sin_acceso', 'nope')
    const r = await buscarRrhh('vacaciones')
    expect(r).toEqual({ ok: false, error: 'No tenés acceso al buscador de Recursos Humanos' })
    expect(m.buscarEnRrhh).not.toHaveBeenCalled()
  })

  it('pasa la sesión del guard, nunca un parámetro', async () => {
    const r = await buscarRrhh('  vacaciones  ')
    expect(r).toEqual({ ok: true, resultados: VACIOS })
    expect(m.buscarEnRrhh).toHaveBeenCalledTimes(1)
    const [ctx, miId, q] = m.buscarEnRrhh.mock.calls[0]!
    expect(ctx).toMatchObject({ email: 'rrhh@mpl.hn', alcance: { tipo: 'todos' }, ambito: AMBITO })
    expect(miId).toBe('66666666-6666-4666-8666-666666666666')
    expect(q).toBe('vacaciones')
  })

  it('relanza lo que no es del guard', async () => {
    m.falloGuard = new Error('se cayó')
    await expect(buscarRrhh('vacaciones')).rejects.toThrow('se cayó')
  })

  it('el archivo solo exporta funciones async', () => {
    const fuente = readFileSync(new URL('./buscador-actions.ts', import.meta.url), 'utf8')
    const exportes = fuente.split(/\r?\n/).filter(l => l.startsWith('export '))
    expect(exportes.length).toBeGreaterThan(0)
    for (const l of exportes) expect(l.startsWith('export async function ')).toBe(true)
  })
})
