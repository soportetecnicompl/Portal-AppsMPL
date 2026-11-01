import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * La página del módulo de Licencias lee las asignaciones de Google con la versión CON caché
 * (`asignacionesDeTenant`), y es a propósito: es un agregado que se abre poco, y una cifra de hace
 * unos minutos no empuja a nadie a apretar un botón equivocado.
 *
 * La ficha del empleado, en cambio, TIENE que leer sin caché y lanzando (ver
 * `app/api/it-manager/google/usuario/route.test.ts`). Este test es la mitad que faltaba: si alguien
 * pasa la página a `leerAsignacionesOFallar`, ella pasaría a depender de un dato accesorio (cada
 * apertura iría a Google, y una falla de la API le quitaría el consumo a toda la lista) y ningún
 * otro test lo vería.
 */

const { requireITManagerPerms, getLicenses, getEmployees, tenantsDeEmpresas, asignacionesDeTenant, leerAsignacionesOFallar } =
  vi.hoisted(() => ({
    requireITManagerPerms: vi.fn(),
    getLicenses: vi.fn(),
    getEmployees: vi.fn(),
    tenantsDeEmpresas: vi.fn(),
    asignacionesDeTenant: vi.fn(),
    leerAsignacionesOFallar: vi.fn(),
  }))

vi.mock('@/lib/it-manager/guard', () => ({ requireITManagerPerms }))
vi.mock('@/lib/it-manager/queries', () => ({ getLicenses, getEmployees }))
vi.mock('@/lib/google/tenants', () => ({ tenantsDeEmpresas }))
vi.mock('@/components/it-manager/licenses-view', () => ({ LicensesView: () => null }))
vi.mock('@/lib/google/licencias', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/google/licencias')>()),
  asignacionesDeTenant,
  leerAsignacionesOFallar,
}))

import LicensesPage from './page'

const TENANT = {
  id: 't1', empresa_id: 'emp-1', dominio: 'mpl.hn', admin_subject: 'admin@mpl.hn',
  ou_por_defecto: '/', activo: true,
}

beforeEach(() => {
  vi.clearAllMocks()
  requireITManagerPerms.mockResolvedValue({
    perms: { role: 'admin' }, ambito: { tipo: 'una', empresaId: 'emp-1' }, empresas: [],
  })
  getLicenses.mockResolvedValue([])
  getEmployees.mockResolvedValue([])
  tenantsDeEmpresas.mockResolvedValue([TENANT])
  asignacionesDeTenant.mockResolvedValue(new Map([['ana@mpl.hn', { skuId: '1010020020', skuName: 'Enterprise Plus' }]]))
  leerAsignacionesOFallar.mockRejectedValue(new Error('no se debe usar en esta página'))
})

describe('página de Licencias — lectura de Google', () => {
  it('usa la lectura CON caché y nunca la estricta (esa es de la ficha y de las escrituras)', async () => {
    await LicensesPage()

    expect(asignacionesDeTenant).toHaveBeenCalledWith(TENANT)
    expect(leerAsignacionesOFallar).not.toHaveBeenCalled()
  })
})
