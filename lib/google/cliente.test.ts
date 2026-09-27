import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { TenantGoogle } from './tipos'

const autorizar = vi.fn()
vi.mock('google-auth-library', () => ({
  JWT: class {
    constructor(public opciones: unknown) {}
    authorize = autorizar
  },
}))

import { tokenVigente, tokenPara, limpiarCacheDeTokens } from './cliente'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

describe('tokenVigente', () => {
  it('sin entrada en caché, no hay token', () => {
    expect(tokenVigente(undefined, 1_000)).toBeNull()
  })

  it('con un token que vence dentro de mucho, lo reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 1_000_000 }, 1_000)).toBe('abc')
  })

  it('con un token ya vencido, no lo reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 500 }, 1_000)).toBeNull()
  })

  // El margen evita el token que vence en pleno vuelo de la petición.
  it('con un token que vence en 30 segundos, lo descarta por el margen', () => {
    expect(tokenVigente({ token: 'abc', expira: 30_000 }, 0)).toBeNull()
  })

  it('con un token que vence en 5 minutos, lo reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 300_000 }, 0)).toBe('abc')
  })

  // El borde exacto. Sin estos dos casos, cambiar `>` por `>=` o mover el margen un
  // milisegundo no rompe ningún test, y el margen es justamente lo que evita que un token
  // venza en pleno vuelo de la petición.
  it('un token que vence exactamente en el margen NO se reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 60_000 }, 0)).toBeNull()
  })

  it('un token que vence un milisegundo después del margen sí se reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 60_001 }, 0)).toBe('abc')
  })
})

describe('tokenPara', () => {
  beforeEach(() => {
    limpiarCacheDeTokens()
    autorizar.mockReset()
    process.env.GOOGLE_SA_EMAIL = 'portal@proyecto.iam.gserviceaccount.com'
    process.env.GOOGLE_SA_PRIVATE_KEY =
      '-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBg\\n-----END PRIVATE KEY-----\\n'
  })

  it('pide el token una sola vez y reusa el cacheado', async () => {
    autorizar.mockResolvedValue({ access_token: 'tok-1', expiry_date: Date.now() + 3_600_000 })

    expect(await tokenPara(TENANT)).toBe('tok-1')
    expect(await tokenPara(TENANT)).toBe('tok-1')
    expect(autorizar).toHaveBeenCalledTimes(1)
  })

  it('cachea por admin_subject: otro tenant pide su propio token', async () => {
    autorizar
      .mockResolvedValueOnce({ access_token: 'tok-mpl', expiry_date: Date.now() + 3_600_000 })
      .mockResolvedValueOnce({ access_token: 'tok-aisa', expiry_date: Date.now() + 3_600_000 })

    expect(await tokenPara(TENANT)).toBe('tok-mpl')
    expect(await tokenPara({ ...TENANT, admin_subject: 'servicios@aisa.hn', dominio: 'aisa.hn' }))
      .toBe('tok-aisa')
    expect(autorizar).toHaveBeenCalledTimes(2)
  })

  it('si Google no devuelve token, falla con un mensaje que nombra el dominio', async () => {
    autorizar.mockResolvedValue({ access_token: undefined, expiry_date: undefined })
    await expect(tokenPara(TENANT)).rejects.toThrowError(/mpl\.hn/)
  })
})
