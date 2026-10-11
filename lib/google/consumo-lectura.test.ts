import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * El consumo de Google en las pantallas de IT Manager es un dato ACCESORIO: la lectura es la
 * tolerante y con caché (`asignacionesDeTenant`), nunca la estricta del camino de escritura, y
 * nada de lo que pase al preguntarle a Google puede propagarse a la página que la pide.
 */

const { tenantsDeEmpresas, asignacionesDeTenant, leerAsignacionesOFallar } = vi.hoisted(() => ({
  tenantsDeEmpresas: vi.fn(),
  asignacionesDeTenant: vi.fn(),
  leerAsignacionesOFallar: vi.fn(),
}))

vi.mock('@/lib/google/tenants', () => ({ tenantsDeEmpresas }))
vi.mock('@/lib/google/licencias', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/google/licencias')>()),
  asignacionesDeTenant,
  leerAsignacionesOFallar,
}))

import { leerConsumoGoogle, TIEMPO_MAXIMO_MS } from './consumo-lectura'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

const tenant = (empresa_id: string) => ({
  id: `t-${empresa_id}`, empresa_id, dominio: `${empresa_id}.hn`, admin_subject: `admin@${empresa_id}.hn`,
  ou_por_defecto: '/', activo: true,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  tenantsDeEmpresas.mockResolvedValue([tenant('emp-1')])
  asignacionesDeTenant.mockResolvedValue(new Map([
    ['ana@emp-1.hn', { skuId: 'SKU-1', skuName: 'Enterprise Plus' }],
    ['luis@emp-1.hn', { skuId: 'SKU-1', skuName: 'Enterprise Plus' }],
  ]))
  leerAsignacionesOFallar.mockRejectedValue(new Error('no se debe usar acá'))
})

describe('leerConsumoGoogle', () => {
  it('cuenta por empresa y devuelve los SKU que ofrece Google', async () => {
    const r = await leerConsumoGoogle('admin', ambitoUna('emp-1'))

    expect(r.consumo).toEqual({ 'emp-1': { 'SKU-1': 2 } })
    expect(r.skusConocidos).toEqual([{ skuId: 'SKU-1', skuName: 'Enterprise Plus' }])
  })

  it('el técnico también lo ve (tiene `ver`)', async () => {
    const r = await leerConsumoGoogle('tecnico', ambitoUna('emp-1'))
    expect(r.consumo).toEqual({ 'emp-1': { 'SKU-1': 2 } })
  })

  // El viewer no ve nada de Google (§6 del diseño): ni se pregunta.
  it('el viewer no ve Google: no se le pregunta a nadie', async () => {
    const r = await leerConsumoGoogle('viewer', ambitoUna('emp-1'))

    expect(r).toEqual({ consumo: {}, skusConocidos: [] })
    expect(tenantsDeEmpresas).not.toHaveBeenCalled()
    expect(asignacionesDeTenant).not.toHaveBeenCalled()
  })

  it('en consolidado cuenta cada empresa sobre su propio tenant, sin sumar', async () => {
    tenantsDeEmpresas.mockResolvedValue([tenant('emp-1'), tenant('emp-2')])
    asignacionesDeTenant.mockImplementation(async (t: { empresa_id: string }) =>
      t.empresa_id === 'emp-1'
        ? new Map([['a@x.hn', { skuId: 'SKU-1', skuName: '' }]])
        : new Map([['b@x.hn', { skuId: 'SKU-1', skuName: '' }], ['c@x.hn', { skuId: 'SKU-1', skuName: '' }]]))

    const r = await leerConsumoGoogle('admin', ambitoVarias(['emp-1', 'emp-2']))

    expect(r.consumo).toEqual({ 'emp-1': { 'SKU-1': 1 }, 'emp-2': { 'SKU-1': 2 } })
  })

  it('usa la lectura con caché y nunca la estricta', async () => {
    await leerConsumoGoogle('admin', ambitoUna('emp-1'))

    expect(asignacionesDeTenant).toHaveBeenCalledWith(tenant('emp-1'))
    expect(leerAsignacionesOFallar).not.toHaveBeenCalled()
  })

  // Si esto lanzara, las pantallas que lo piden se caerían por un dato accesorio.
  it('si algo lanza, devuelve vacío y lo deja en el log: nunca propaga', async () => {
    tenantsDeEmpresas.mockRejectedValue(new Error('base caída'))

    await expect(leerConsumoGoogle('admin', ambitoUna('emp-1'))).resolves.toEqual({ consumo: {}, skusConocidos: [] })
    expect(console.error).toHaveBeenCalled()
  })

  it('si la lectura de un tenant lanza, descarta todo el consumo (no devuelve un conteo a medias)', async () => {
    tenantsDeEmpresas.mockResolvedValue([tenant('emp-1'), tenant('emp-2')])
    asignacionesDeTenant
      .mockResolvedValueOnce(new Map([['a@x.hn', { skuId: 'SKU-1', skuName: '' }]]))
      .mockRejectedValueOnce(new Error('Google cayó'))

    await expect(leerConsumoGoogle('admin', ambitoVarias(['emp-1', 'emp-2'])))
      .resolves.toEqual({ consumo: {}, skusConocidos: [] })
  })

  // "Google no responde" incluye que se CUELGUE: la lectura no tiene tope propio, y sin éste la
  // pantalla (Usuarios, el asistente de alta…) esperaría hasta que la plataforma la corte.
  it('si Google se cuelga, a los pocos segundos devuelve vacío y la pantalla sigue', async () => {
    vi.useFakeTimers()
    try {
      asignacionesDeTenant.mockReturnValue(new Promise(() => {}))

      const lectura = leerConsumoGoogle('admin', ambitoUna('emp-1'))
      await vi.advanceTimersByTimeAsync(TIEMPO_MAXIMO_MS)

      await expect(lectura).resolves.toEqual({ consumo: {}, skusConocidos: [] })
      expect(console.error).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('si contesta a tiempo no espera el tope ni deja el temporizador vivo', async () => {
    vi.useFakeTimers()
    try {
      const lectura = leerConsumoGoogle('admin', ambitoUna('emp-1'))
      await vi.advanceTimersByTimeAsync(0)

      await expect(lectura).resolves.toMatchObject({ consumo: { 'emp-1': { 'SKU-1': 2 } } })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
