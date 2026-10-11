import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * La ruta de la ficha del empleado, con SOLO los bordes de red mockeados (sesión, tenant, Google).
 * La unión de SKU y la consulta a `licenses` corren de verdad: lo que se prueba acá es el cableado
 * de `GET`, que los tests de los helpers no ven. Es el test que atrapa la reintroducción del
 * agujero: `skusDisponibles` derivado SÓLO de las asignaciones, sin los SKU de las licencias del
 * portal, deja sin ofrecer un plan comprado que nadie tiene todavía.
 */

const { requireITManagerPerms, tenantDeEmpresa, obtenerUsuario, asignacionesDeTenant, leerAsignacionesOFallar, clienteConAmbito } = vi.hoisted(() => ({
  requireITManagerPerms: vi.fn(),
  tenantDeEmpresa: vi.fn(),
  obtenerUsuario: vi.fn(),
  asignacionesDeTenant: vi.fn(),
  leerAsignacionesOFallar: vi.fn(),
  clienteConAmbito: vi.fn(),
}))

vi.mock('@/lib/it-manager/guard', () => ({ requireITManagerPerms }))
vi.mock('@/lib/google/tenants', () => ({ tenantDeEmpresa }))
vi.mock('@/lib/google/directorio', () => ({ obtenerUsuario }))
vi.mock('@/lib/empresas/cliente', () => ({ clienteConAmbito }))
// `skusAsignables` se queda real: es la mitad de la unión que ya existía.
vi.mock('@/lib/google/licencias', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/google/licencias')>()),
  asignacionesDeTenant,
  leerAsignacionesOFallar,
}))

import { GET } from './route'

const AMBITO = { tipo: 'varias', empresaIds: ['emp-1', 'emp-2'] }
const TENANT = {
  id: 't1', empresa_id: 'emp-1', dominio: 'mpl.hn', admin_subject: 'admin@mpl.hn',
  ou_por_defecto: '/', activo: true,
}

/** Un `clienteConAmbito` falso que registra cada consulta (tabla + filtros) y devuelve filas fijas. */
function dobleDb(licencias: unknown[]) {
  const consultas: { tabla: string; filtros: [string, string][] }[] = []
  const db = {
    tabla(nombre: string) {
      const consulta = { tabla: nombre, filtros: [] as [string, string][] }
      consultas.push(consulta)
      const builder: Record<string, unknown> = {
        eq(col: string, val: string) { consulta.filtros.push([col, val]); return builder },
        maybeSingle: async () => ({
          data: nombre === 'employees' ? { id: 'e1', email: 'Ana@mpl.hn', empresa_id: 'emp-1' } : null,
          error: null,
        }),
        then(res: (v: unknown) => unknown) {
          return Promise.resolve({ data: nombre === 'licenses' ? licencias : [], error: null }).then(res)
        },
      }
      return builder
    },
  }
  return { db, consultas }
}

const pedir = () => GET(new NextRequest('http://localhost/api/it-manager/google/usuario?employeeId=e1'))

beforeEach(() => {
  vi.clearAllMocks()
  requireITManagerPerms.mockResolvedValue({ ambito: AMBITO, perms: { role: 'admin' } })
  tenantDeEmpresa.mockResolvedValue(TENANT)
  obtenerUsuario.mockResolvedValue({
    primaryEmail: 'ana@mpl.hn', suspended: false, isAdmin: false, isDelegatedAdmin: false,
    isEnrolledIn2Sv: true, lastLoginTime: '2026-09-01T00:00:00.000Z', orgUnitPath: '/',
  })
  leerAsignacionesOFallar.mockResolvedValue(new Map([
    ['ana@mpl.hn', { skuId: '1010020020', skuName: 'Enterprise Plus' }],
  ]))
})

describe('GET /api/it-manager/google/usuario — skusDisponibles', () => {
  // El agujero: la empresa compró un plan nuevo y todavía no se lo dio a nadie. Google no lo
  // reporta, pero el operador ya lo declaró en el módulo de Licencias.
  it('ofrece también el SKU de una licencia del portal que nadie tiene asignado en Google', async () => {
    const { db } = dobleDb([{ name: 'Workspace Business', google_sku_id: '1010020027' }])
    clienteConAmbito.mockReturnValue(db)

    const cuerpo = await (await pedir()).json()

    expect(cuerpo.skusDisponibles).toEqual([
      { skuId: '1010020020', skuName: 'Enterprise Plus' },
      { skuId: '1010020027', skuName: 'Workspace Business' },
    ])
  })

  it('consulta licenses por el cliente con el ámbito de la sesión y acotada a la empresa del tenant', async () => {
    const { db, consultas } = dobleDb([])
    clienteConAmbito.mockReturnValue(db)

    await pedir()

    expect(clienteConAmbito).toHaveBeenCalledWith(AMBITO)
    const deLicencias = consultas.filter(c => c.tabla === 'licenses')
    expect(deLicencias).toHaveLength(1)
    // En consolidado el ámbito alcanza a emp-1 y emp-2: sin este filtro, la ficha de un empleado
    // de emp-1 ofrecería SKU declarados sólo en emp-2.
    expect(deLicencias[0].filtros).toContainEqual(['empresa_id', 'emp-1'])
  })

  it('deduplica: un SKU que está en las dos fuentes sale una vez, con el nombre de Google', async () => {
    const { db } = dobleDb([{ name: 'Lo que escribió el operador', google_sku_id: '1010020020' }])
    clienteConAmbito.mockReturnValue(db)

    const cuerpo = await (await pedir()).json()

    expect(cuerpo.skusDisponibles).toEqual([{ skuId: '1010020020', skuName: 'Enterprise Plus' }])
  })
})

describe('GET /api/it-manager/google/usuario — licencias en vivo', () => {
  // El contrato de la ruta es "consulta en vivo": la caché de 5 minutos es por instancia y no
  // sobrevive a una escritura en otra. Si alguien vuelve a `asignacionesDeTenant`, esto se pone rojo.
  it('lee las licencias sin caché: usa leerAsignacionesOFallar y nunca asignacionesDeTenant', async () => {
    const { db } = dobleDb([])
    clienteConAmbito.mockReturnValue(db)

    const cuerpo = await (await pedir()).json()

    expect(leerAsignacionesOFallar).toHaveBeenCalledWith(TENANT)
    expect(asignacionesDeTenant).not.toHaveBeenCalled()
    expect(cuerpo.licencia).toBe('Enterprise Plus')
    expect(cuerpo.licenciaNoLeida).toBe(false)
  })

  it('si la lectura de licencias falla, responde igual y lo marca como no leída (no como "sin licencia")', async () => {
    leerAsignacionesOFallar.mockRejectedValue(new Error('Google respondió 503'))
    const { db } = dobleDb([{ name: 'Workspace Business', google_sku_id: '1010020027' }])
    clienteConAmbito.mockReturnValue(db)

    const res = await pedir()
    const cuerpo = await res.json()

    // La ficha no se cae por un dato accesorio…
    expect(res.status).toBe(200)
    expect(cuerpo.existe).toBe(true)
    expect(cuerpo.correo).toBe('ana@mpl.hn')
    // …pero tampoco disfraza el fallo de "no tiene licencia".
    expect(cuerpo.licenciaNoLeida).toBe(true)
    expect(cuerpo.licencia).toBeNull()
    expect(cuerpo.skuId).toBeNull()
  })

  it('una persona sin licencia, con la lectura bien hecha, NO se marca como no leída', async () => {
    leerAsignacionesOFallar.mockResolvedValue(new Map())
    const { db } = dobleDb([])
    clienteConAmbito.mockReturnValue(db)

    const cuerpo = await (await pedir()).json()

    expect(cuerpo.licencia).toBeNull()
    expect(cuerpo.licenciaNoLeida).toBe(false)
  })
})
