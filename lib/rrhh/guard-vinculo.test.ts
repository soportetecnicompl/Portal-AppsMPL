import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/portal-admin/queries', () => ({
  getPortalUserByEmail: vi.fn(),
  getPortalRoleByKey: vi.fn(),
}))
vi.mock('@/lib/empresas/guard', () => ({
  ErrorEmpresa: class extends Error {},
  resolverContextoEmpresa: vi.fn(),
}))

interface Consulta { tabla: string; columnas: string; filtro: 'in' | 'eq'; valor: unknown }
const consultas: Consulta[] = []
let responder: (c: Consulta) => { data: unknown; error: unknown }

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: (tabla: string) => ({
      select: (columnas: string) => {
        const terminar = (filtro: 'in' | 'eq') => (_col: string, valor: unknown) => {
          const c: Consulta = { tabla, columnas, filtro, valor }
          consultas.push(c)
          return Promise.resolve(responder(c))
        }
        return { in: terminar('in'), eq: terminar('eq') }
      },
    }),
  }),
}))

const { getEmployeeIdsPorEmails } = await import('./guard')

beforeEach(() => {
  consultas.length = 0
  responder = () => ({ data: [], error: null })
})

describe('getEmployeeIdsPorEmails', () => {
  it('un error de la base RECHAZA la promesa en vez de devolver un mapa incompleto', async () => {
    responder = () => ({ data: null, error: { message: 'timeout' } })
    await expect(getEmployeeIdsPorEmails(['a@mpl.hn'])).rejects.toThrow(/vínculo/)
  })

  it('un error en el segundo trozo también rechaza', async () => {
    const correos = Array.from({ length: 81 }, (_, i) => `p${i}@mpl.hn`)
    let n = 0
    responder = () => (++n === 2 ? { data: null, error: { message: 'caído' } } : { data: [], error: null })
    await expect(getEmployeeIdsPorEmails(correos)).rejects.toThrow()
  })

  it('81 correos distintos son 2 consultas, la primera de 80', async () => {
    const correos = Array.from({ length: 81 }, (_, i) => `p${i}@mpl.hn`)
    await getEmployeeIdsPorEmails(correos)
    expect(consultas).toHaveLength(2)
    expect((consultas[0].valor as string[]).length).toBe(80)
    expect((consultas[1].valor as string[]).length).toBe(1)
  })

  it('deduplica y normaliza antes de consultar', async () => {
    await getEmployeeIdsPorEmails(['A@mpl.hn', ' a@MPL.hn ', 'a@mpl.hn'])
    expect(consultas).toHaveLength(1)
    expect(consultas[0].valor).toEqual(['a@mpl.hn'])
  })

  it('pide solo id,email de employees', async () => {
    await getEmployeeIdsPorEmails(['a@mpl.hn'])
    expect(consultas[0].tabla).toBe('employees')
    expect(consultas[0].columnas).toBe('id,email')
  })

  it('normaliza también lo que devuelve la base', async () => {
    responder = () => ({ data: [{ id: 'id-1', email: ' Ana@MPL.hn ' }], error: null })
    const mapa = await getEmployeeIdsPorEmails(['ana@mpl.hn'])
    expect(mapa.get('ana@mpl.hn')).toBe('id-1')
  })

  it('los correos con comillas o barra invertida van de a uno con eq, no en el in', async () => {
    responder = c =>
      c.filtro === 'eq' && c.valor === 'o"brien@mpl.hn'
        ? { data: [{ id: 'id-9', email: 'o"brien@mpl.hn' }], error: null }
        : { data: [], error: null }
    const mapa = await getEmployeeIdsPorEmails(['ok@mpl.hn', 'O"Brien@mpl.hn', 'a\\b@mpl.hn'])
    const ins = consultas.filter(c => c.filtro === 'in')
    const eqs = consultas.filter(c => c.filtro === 'eq')
    expect(ins).toHaveLength(1)
    expect(ins[0].valor).toEqual(['ok@mpl.hn'])
    expect(eqs.map(c => c.valor).sort()).toEqual(['a\\b@mpl.hn', 'o"brien@mpl.hn'])
    expect(mapa.get('o"brien@mpl.hn')).toBe('id-9')
  })

  it('un error en una consulta eq también rechaza', async () => {
    responder = () => ({ data: null, error: { message: 'x' } })
    await expect(getEmployeeIdsPorEmails(['a"b@mpl.hn'])).rejects.toThrow()
  })
})
