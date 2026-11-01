import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import {
  asignacionesDeTenant, invalidarCacheDeLicencias, leerAsignacionesOFallar, limpiarCacheDeLicencias, skusAsignables, type SkuAsignado,
} from './licencias'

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

/**
 * La lectura del camino de ESCRITURA. `asignacionesDeTenant` pinta pantallas y nunca lanza; esta
 * decide si se quita una licencia, y ahí "no pude leer" no puede verse igual que "no tiene".
 */
describe('leerAsignacionesOFallar', () => {
  it('lanza si la API responde con error, en vez de devolver un mapa vacío', async () => {
    fetchMock.mockResolvedValue({
      ok: false, status: 403, json: async () => ({ error: { message: 'Not Authorized' } }),
    } as unknown as Response)

    await expect(leerAsignacionesOFallar(TENANT)).rejects.toThrow()
  })

  describe('traduce el fallo como una operación de licencia, no de cuenta', () => {
    const fallar = (status: number, razon: string | undefined, mensaje: string) => {
      fetchMock.mockResolvedValue({
        ok: false, status,
        json: async () => ({ error: { code: status, message: mensaje, ...(razon ? { errors: [{ reason: razon }] } : {}) } }),
      } as unknown as Response)
      return leerAsignacionesOFallar(TENANT).then(
        () => { throw new Error('se esperaba que lanzara') },
        (e) => e as Error & { status: number },
      )
    }

    it('403: la delegación del dominio', async () => {
      const error = await fallar(403, undefined, 'Forbidden')
      expect(error.message).toMatch(/delegación de todo el dominio/)
      expect(error.message).toMatch(/mpl\.hn/)
    })

    it('403 con razón duplicate sigue siendo la delegación, no "ya existe una cuenta"', async () => {
      const error = await fallar(403, 'duplicate', 'Forbidden')
      expect(error.message).toMatch(/delegación de todo el dominio/)
    })

    it.each([
      [412, 'conditionNotMet', 'Precondition failed'],
      [404, 'notFound', 'Not Found'],
      [409, 'duplicate', 'Conflict'],
      [500, undefined, 'Internal error'],
    ])('%i cae al texto crudo de Google', async (status, razon, mensaje) => {
      const error = await fallar(status, razon, mensaje)
      expect(error.status).toBe(status)
      expect(error.message).toBe(`Google respondió ${status}: ${mensaje}`)
    })
  })

  it('lanza si fetch lanza', async () => {
    fetchMock.mockRejectedValue(new Error('red caída'))

    await expect(leerAsignacionesOFallar(TENANT)).rejects.toThrow('red caída')
  })

  // Un fallo en la segunda página no puede dar por bueno un mapa a medias: faltaría gente.
  it('lanza si falla una página intermedia, no devuelve lo que llevaba', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ items: [{ userId: 'a@mpl.hn', skuId: '1' }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) } as unknown as Response)

    await expect(leerAsignacionesOFallar(TENANT)).rejects.toThrow()
  })

  it('indexa y pagina igual que asignacionesDeTenant', async () => {
    const paginas = () => {
      fetchMock
        .mockResolvedValueOnce(ok({
          items: [
            { userId: 'Ana.Paz@MPL.hn', skuId: '1010020020', skuName: 'Enterprise Plus' },
            { skuId: '2', skuName: 'Sin dueño' },
            { userId: 'sinid@mpl.hn', skuName: 'Sin id' },
          ],
          nextPageToken: 'p2',
        }))
        .mockResolvedValueOnce(ok({ items: [{ userId: 'b@mpl.hn', skuId: '3' }] }))
    }

    paginas()
    const estricto = await leerAsignacionesOFallar(TENANT)
    limpiarCacheDeLicencias()
    paginas()
    const tolerante = await asignacionesDeTenant(TENANT)

    expect(estricto).toEqual(tolerante)
    expect(estricto.get('ana.paz@mpl.hn')).toEqual({ skuId: '1010020020', skuName: 'Enterprise Plus' })
    expect(estricto.get('sinid@mpl.hn')).toEqual({ skuId: null, skuName: 'Sin id' })
    expect(estricto.get('b@mpl.hn')).toEqual({ skuId: '3', skuName: '' })
    expect(estricto.size).toBe(3)
  })

  // Una lectura vieja que diga "no tiene licencia" miente igual que una fallida.
  it('no usa la caché: cada llamada vuelve a la red', async () => {
    fetchMock.mockResolvedValue(ok({ items: [] }))

    await leerAsignacionesOFallar(TENANT)
    await leerAsignacionesOFallar(TENANT)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignora lo que la caché compartida ya tenía', async () => {
    fetchMock.mockResolvedValueOnce(ok({ items: [] }))
    await asignacionesDeTenant(TENANT) // deja una caché vacía de 5 minutos
    fetchMock.mockResolvedValueOnce(ok({ items: [{ userId: 'a@mpl.hn', skuId: '1' }] }))

    expect((await leerAsignacionesOFallar(TENANT)).get('a@mpl.hn')).toEqual({ skuId: '1', skuName: '' })
  })

  it('no escribe en la caché compartida', async () => {
    fetchMock.mockResolvedValueOnce(ok({ items: [{ userId: 'a@mpl.hn', skuId: '1' }] }))
    await leerAsignacionesOFallar(TENANT)
    fetchMock.mockResolvedValueOnce(ok({ items: [] }))

    // Si la estricta hubiera cacheado, esta devolvería a@mpl.hn sin salir a la red.
    expect((await asignacionesDeTenant(TENANT)).size).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('invalidarCacheDeLicencias', () => {
  it('la siguiente lectura vuelve a Google en vez de servir el mapa viejo', async () => {
    fetchMock.mockResolvedValueOnce(ok({ items: [] }))
    expect((await asignacionesDeTenant(TENANT)).size).toBe(0)

    invalidarCacheDeLicencias(TENANT)

    fetchMock.mockResolvedValueOnce(ok({ items: [{ userId: 'ana.paz@mpl.hn', skuId: '1', skuName: 'X' }] }))
    expect((await asignacionesDeTenant(TENANT)).get('ana.paz@mpl.hn')).toEqual({ skuId: '1', skuName: 'X' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('sin invalidar, la lectura de los 5 minutos sigue viva (el comportamiento que se arregla)', async () => {
    fetchMock.mockResolvedValue(ok({ items: [] }))
    await asignacionesDeTenant(TENANT)
    await asignacionesDeTenant(TENANT)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sólo olvida a ese tenant: los otros conservan su caché', async () => {
    const OTRO: TenantGoogle = { ...TENANT, id: 't2', admin_subject: 'otro@aisa.hn', dominio: 'aisa.hn' }
    fetchMock.mockResolvedValue(ok({ items: [] }))
    await asignacionesDeTenant(TENANT)
    await asignacionesDeTenant(OTRO)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    invalidarCacheDeLicencias(TENANT)
    await asignacionesDeTenant(OTRO)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await asignacionesDeTenant(TENANT)
    expect(fetchMock).toHaveBeenCalledTimes(3)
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
