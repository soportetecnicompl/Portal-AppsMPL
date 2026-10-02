import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import { asignacionesDeTenant, limpiarCacheDeLicencias, skusAsignables, type SkuAsignado } from './licencias'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const ok = (cuerpo: unknown) => ({ ok: true, status: 200, json: async () => cuerpo }) as unknown as Response

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  limpiarCacheDeLicencias()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('asignacionesDeTenant', () => {
  it('indexa por correo en minúsculas', async () => {
    fetchMock.mockResolvedValue(ok({
      items: [{ userId: 'Ana.Paz@MPL.hn', productId: 'Google-Apps', skuId: '1010020027', skuName: 'Enterprise Plus' }],
    }))

    const mapa = await asignacionesDeTenant(TENANT)
    expect(mapa.get('ana.paz@mpl.hn')).toEqual({ skuId: '1010020027', skuName: 'Enterprise Plus' })
  })

  it('devuelve el id del SKU además del nombre', async () => {
    fetchMock.mockResolvedValue(ok({
      items: [{ userId: 'Ana.Paz@MPL.hn', skuId: '1010020020', skuName: 'Enterprise Plus' }],
    }))

    const mapa = await asignacionesDeTenant(TENANT)

    expect(mapa.get('ana.paz@mpl.hn')).toEqual({ skuId: '1010020020', skuName: 'Enterprise Plus' })
  })

  it('un item sin skuName no pierde el id', async () => {
    fetchMock.mockResolvedValue(ok({ items: [{ userId: 'a@mpl.hn', skuId: '1010020020' }] }))

    expect(await asignacionesDeTenant(TENANT)).toEqual(
      new Map([['a@mpl.hn', { skuId: '1010020020', skuName: '' }]]),
    )
  })

  it('un item sin skuId queda con skuId null, no con una cadena vacía', async () => {
    fetchMock.mockResolvedValue(ok({ items: [{ userId: 'a@mpl.hn', skuName: 'Enterprise Plus' }] }))

    expect(await asignacionesDeTenant(TENANT)).toEqual(
      new Map([['a@mpl.hn', { skuId: null, skuName: 'Enterprise Plus' }]]),
    )
  })

  // Un item mal formado no puede llevarse puestos a los que vienen después en la página.
  it('un item sin userId se salta y no corta el resto de la página', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockResolvedValue(ok({
      items: [
        { userId: 'a@mpl.hn', skuId: '1', skuName: 'Uno' },
        { skuId: '2', skuName: 'Sin dueño' },
        { userId: 'c@mpl.hn', skuId: '3', skuName: 'Tres' },
      ],
    }))

    const mapa = await asignacionesDeTenant(TENANT)

    expect([...mapa.keys()]).toEqual(['a@mpl.hn', 'c@mpl.hn'])
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('pagina hasta agotar nextPageToken', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ items: [{ userId: 'a@mpl.hn', skuName: 'Enterprise Plus' }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(ok({ items: [{ userId: 'b@mpl.hn', skuName: 'Enterprise Standard' }] }))

    const mapa = await asignacionesDeTenant(TENANT)
    expect(mapa.size).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('cachea: la segunda llamada no vuelve a la red', async () => {
    fetchMock.mockResolvedValue(ok({ items: [] }))

    await asignacionesDeTenant(TENANT)
    await asignacionesDeTenant(TENANT)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  // El panel de huérfanos no puede caerse porque las licencias no estén disponibles.
  it('si la API de licencias falla, devuelve un mapa vacío en vez de lanzar', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) } as unknown as Response)
    await expect(asignacionesDeTenant(TENANT)).resolves.toEqual(new Map())
  })

  // `ok: false` sale por el `break` y nunca llega al `catch`: esta es la rama que atrapa errores de red.
  it('si fetch lanza, devuelve un mapa vacío en vez de lanzar y deja registro del error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockRejectedValue(new Error('red caída'))

    await expect(asignacionesDeTenant(TENANT)).resolves.toEqual(new Map())
    expect(error).toHaveBeenCalledWith(
      '[google] no se pudieron leer las licencias',
      expect.objectContaining({ dominio: 'mpl.hn', message: 'red caída' }),
    )
    error.mockRestore()
  })
})

describe('skusAsignables', () => {
  const mapa = (...filas: [string, SkuAsignado][]) => new Map(filas)

  it('deduplica: un SKU que tienen varios aparece una vez', () => {
    const lista = skusAsignables(mapa(
      ['a@mpl.hn', { skuId: '1010020027', skuName: 'Business Standard' }],
      ['b@mpl.hn', { skuId: '1010020027', skuName: 'Business Standard' }],
      ['c@mpl.hn', { skuId: '1010020020', skuName: 'Enterprise Plus' }],
    ))

    expect(lista).toEqual([
      { skuId: '1010020027', skuName: 'Business Standard' },
      { skuId: '1010020020', skuName: 'Enterprise Plus' },
    ])
  })

  // No se puede asignar un SKU cuyo id no conocemos: una opción con value="" no sirve de nada.
  it('descarta las asignaciones sin id', () => {
    const lista = skusAsignables(mapa(
      ['a@mpl.hn', { skuId: null, skuName: 'Sin id' }],
      ['b@mpl.hn', { skuId: '1010020020', skuName: 'Enterprise Plus' }],
    ))

    expect(lista).toEqual([{ skuId: '1010020020', skuName: 'Enterprise Plus' }])
  })

  it('un mapa vacío da una lista vacía', () => {
    expect(skusAsignables(new Map())).toEqual([])
  })
})
