import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * La página de Onboarding lee el consumo de Google con la versión CON caché y tolerante
 * (`asignacionesDeTenant`) y NUNCA con la estricta (`leerAsignacionesOFallar`, del camino de
 * escritura). El consumo es un dato accesorio: si la lectura estricta se colara acá, cada apertura
 * iría a Google y una falla de su API tumbaría una pantalla de trabajo diario.
 *
 * Y la página no se cae cuando Google no contesta: sigue pasando sus datos a la vista, con el
 * consumo vacío (la vista cae al conteo interno y lo etiqueta).
 */

const { getProcesosAbiertosParaIt, requireITManagerPerms, queries, tenantsDeEmpresas, asignacionesDeTenant, leerAsignacionesOFallar, vista } =
  vi.hoisted(() => ({
    getProcesosAbiertosParaIt: vi.fn(async () => [] as unknown[]),
    requireITManagerPerms: vi.fn(),
    queries: { getLicenses: vi.fn(), getEmployees: vi.fn(), getAssets: vi.fn() },
    tenantsDeEmpresas: vi.fn(),
    asignacionesDeTenant: vi.fn(),
    leerAsignacionesOFallar: vi.fn(),
    vista: vi.fn(() => null),
  }))

vi.mock('@/lib/it-manager/guard', () => ({ requireITManagerPerms }))
vi.mock('@/lib/it-manager/queries', () => queries)
vi.mock('@/lib/google/tenants', () => ({ tenantsDeEmpresas }))
vi.mock('@/lib/google/licencias', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/google/licencias')>()),
  asignacionesDeTenant,
  leerAsignacionesOFallar,
}))
vi.mock('@/components/it-manager/onboarding-tarjetas', () => ({ OnboardingTarjetas: vista }))
vi.mock('@/lib/rrhh/procesos-server', () => ({ getProcesosAbiertosParaIt }))

import Pagina from './page'

const TENANT = {
  id: 't1', empresa_id: 'emp-1', dominio: 'mpl.hn', admin_subject: 'admin@mpl.hn',
  ou_por_defecto: '/', activo: true,
}

/** Las props con que la página llamó a la vista (el árbol es <div>…<Vista …/></div>). */
async function propsDeLaVista() {
  const arbol = await Pagina()
  const buscar = (n: unknown): Record<string, unknown> | null => {
    if (!n || typeof n !== 'object') return null
    const el = n as { type?: unknown; props?: { children?: unknown } & Record<string, unknown> }
    if (el.type === vista) return el.props ?? null
    const hijos = el.props?.children
    for (const h of Array.isArray(hijos) ? hijos : [hijos]) {
      const r = buscar(h)
      if (r) return r
    }
    return null
  }
  return buscar(arbol)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  requireITManagerPerms.mockResolvedValue({
    perms: { role: 'admin' }, ambito: { tipo: 'una', empresaId: 'emp-1' }, empresas: [],
  })
  getProcesosAbiertosParaIt.mockResolvedValue([])
  queries.getLicenses.mockResolvedValue([])
  queries.getEmployees.mockResolvedValue([])
  queries.getAssets.mockResolvedValue([])
  tenantsDeEmpresas.mockResolvedValue([TENANT])
  asignacionesDeTenant.mockResolvedValue(new Map([['ana@mpl.hn', { skuId: 'SKU-1', skuName: 'Enterprise Plus' }]]))
  leerAsignacionesOFallar.mockRejectedValue(new Error('no se debe usar en esta página'))
})

describe('página de Onboarding — consumo de Google', () => {
  it('usa la lectura CON caché y nunca la estricta', async () => {
    await Pagina()

    expect(asignacionesDeTenant).toHaveBeenCalledWith(TENANT)
    expect(leerAsignacionesOFallar).not.toHaveBeenCalled()
  })

  it('le pasa a la vista el consumo por empresa', async () => {
    const props = await propsDeLaVista()
    expect(props?.consumo).toEqual({ 'emp-1': { 'SKU-1': 1 } })
  })

  it('le pasa a las tarjetas solo los ingresos y solo el inventario disponible', async () => {
    getProcesosAbiertosParaIt.mockResolvedValue([
      { id: 'p1', tipo: 'onboarding' }, { id: 'p2', tipo: 'offboarding' },
    ])
    queries.getAssets.mockResolvedValue([
      { id: 'a1', status: 'available' }, { id: 'a2', status: 'assigned' },
    ])

    const props = await propsDeLaVista()

    expect((props?.procesos as { id: string }[]).map(p => p.id)).toEqual(['p1'])
    expect((props?.availableAssets as { id: string }[]).map(a => a.id)).toEqual(['a1'])
    expect(typeof props?.hoy).toBe('string')
  })

  it('el viewer no ve Google: ni se pregunta, y la vista recibe consumo vacío', async () => {
    requireITManagerPerms.mockResolvedValue({
      perms: { role: 'viewer' }, ambito: { tipo: 'una', empresaId: 'emp-1' }, empresas: [],
    })

    const props = await propsDeLaVista()

    expect(asignacionesDeTenant).not.toHaveBeenCalled()
    expect(props?.consumo).toEqual({})
  })

  // Lo más importante: un dato accesorio no puede tumbar la pantalla.
  it('si Google (o la base de tenants) falla, la página sigue en pie con consumo vacío', async () => {
    tenantsDeEmpresas.mockRejectedValue(new Error('Google no respondió'))

    const props = await propsDeLaVista()

    expect(props).toBeTruthy()
    expect(props?.consumo).toEqual({})
  })
})
