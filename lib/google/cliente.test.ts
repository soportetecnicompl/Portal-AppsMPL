import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { TenantGoogle } from './tipos'

const autorizar = vi.fn()
/** Las opciones con que se construyó cada JWT: a quién suplanta y con qué scopes. */
const construido = vi.fn()
vi.mock('google-auth-library', () => ({
  JWT: class {
    constructor(public opciones: unknown) {
      construido(opciones)
    }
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
    construido.mockReset()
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

describe('tokenPara con correo suplantado', () => {
  const vigente = (token: string) => ({ access_token: token, expiry_date: Date.now() + 3_600_000 })

  beforeEach(() => {
    limpiarCacheDeTokens()
    autorizar.mockReset()
    construido.mockReset()
    process.env.GOOGLE_SA_EMAIL = 'portal@proyecto.iam.gserviceaccount.com'
    process.env.GOOGLE_SA_PRIVATE_KEY =
      '-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBg\\n-----END PRIVATE KEY-----\\n'
  })

  // Los llamadores de siempre (directorio, licencias) no deben empezar a pedir Calendar: con
  // delegación de dominio, pedir un scope no autorizado tumba el token ENTERO, y el directorio
  // dejaría de andar hasta que alguien autorice Calendar en la consola.
  it('sin subject suplanta al admin con los tres scopes de administración, sin Calendar', async () => {
    autorizar.mockResolvedValue(vigente('tok-admin'))

    await tokenPara(TENANT)

    expect(construido).toHaveBeenCalledWith(expect.objectContaining({
      subject: 'servicios@mpl.hn',
      scopes: [
        'https://www.googleapis.com/auth/admin.directory.user',
        'https://www.googleapis.com/auth/admin.directory.user.security',
        'https://www.googleapis.com/auth/apps.licensing',
      ],
    }))
  })

  it('con subject suplanta a ese correo y pide SOLO el scope de Calendar', async () => {
    autorizar.mockResolvedValue(vigente('tok-ana'))

    expect(await tokenPara(TENANT, 'ana.paz@mpl.hn')).toBe('tok-ana')

    expect(construido).toHaveBeenCalledWith(expect.objectContaining({
      subject: 'ana.paz@mpl.hn',
      scopes: ['https://www.googleapis.com/auth/calendar.events'],
    }))
  })

  it('el token se cachea por correo suplantado, no solo por admin_subject', async () => {
    autorizar
      .mockResolvedValueOnce(vigente('tok-ana'))
      .mockResolvedValueOnce(vigente('tok-luis'))

    expect(await tokenPara(TENANT, 'ana.paz@mpl.hn')).toBe('tok-ana')
    expect(await tokenPara(TENANT, 'luis.mejia@mpl.hn')).toBe('tok-luis')
    expect(await tokenPara(TENANT, 'ana.paz@mpl.hn')).toBe('tok-ana')
    expect(autorizar).toHaveBeenCalledTimes(2)
  })

  // Mismo correo, scopes distintos: si compartieran la entrada, el directorio recibiría un token
  // que solo sirve para Calendar (o el calendario compartido uno sin Calendar).
  it('el admin como subject no comparte token con el admin sin subject', async () => {
    autorizar
      .mockResolvedValueOnce(vigente('tok-directorio'))
      .mockResolvedValueOnce(vigente('tok-calendario'))

    expect(await tokenPara(TENANT)).toBe('tok-directorio')
    expect(await tokenPara(TENANT, 'servicios@mpl.hn')).toBe('tok-calendario')
    expect(await tokenPara(TENANT)).toBe('tok-directorio')
    expect(autorizar).toHaveBeenCalledTimes(2)
  })

  it('normaliza el correo: mayúsculas y espacios caen en la misma entrada de caché', async () => {
    autorizar.mockResolvedValue(vigente('tok-ana'))

    await tokenPara(TENANT, '  Ana.Paz@MPL.hn ')
    await tokenPara(TENANT, 'ana.paz@mpl.hn')

    expect(autorizar).toHaveBeenCalledTimes(1)
    expect(construido).toHaveBeenCalledWith(expect.objectContaining({ subject: 'ana.paz@mpl.hn' }))
  })

  it.each([
    'ana.paz@aisa.hn',
    'ana.paz@otrompl.hn',
    'ana.paz@sub.mpl.hn',
    'ana.paz@mpl.hn.evil.com',
    'ana@paz@mpl.hn',
    'ana@mpl.hn@mpl.hn',
    '@mpl.hn',
    'ana paz@mpl.hn',
    'ana.paz.mpl.hn',
    '',
  ])('un subject fuera del dominio del tenant se rechaza sin pedir token: %s', async (subject) => {
    autorizar.mockResolvedValue(vigente('tok-x'))

    const error = await tokenPara(TENANT, subject).then(() => null, (e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    // Un subject vacío no cae al admin: también se rechaza.
    if (subject) expect((error as Error).message).not.toContain(subject)
    expect(construido).not.toHaveBeenCalled()
    expect(autorizar).not.toHaveBeenCalled()
  })

  it('si Google no devuelve token para un colaborador, el mensaje no incluye su correo', async () => {
    autorizar.mockResolvedValue({ access_token: undefined, expiry_date: undefined })

    const error = await tokenPara(TENANT, 'ana.paz@mpl.hn').then(() => null, (e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe(
      'Google no devolvió un token de Calendar para mpl.hn. Verificá que la delegación autorice el scope de Calendar.',
    )
  })

  it('si Google no devuelve token para el admin, el mensaje nombra al admin y al dominio', async () => {
    autorizar.mockResolvedValue({ access_token: undefined, expiry_date: undefined })

    const error = await tokenPara(TENANT).then(() => null, (e: unknown) => e)

    expect((error as Error).message).toBe(
      'Google no devolvió un token para mpl.hn. Verificá que servicios@mpl.hn sea admin de ese dominio y que la delegación esté autorizada.',
    )
  })

  // El dominio de la fila puede venir con otra capitalización que el correo.
  it('compara el dominio sin distinguir mayúsculas', async () => {
    autorizar.mockResolvedValue(vigente('tok-ana'))

    expect(await tokenPara({ ...TENANT, dominio: 'MPL.hn' }, 'ana.paz@mpl.hn')).toBe('tok-ana')
    expect(construido).toHaveBeenCalledWith(expect.objectContaining({ subject: 'ana.paz@mpl.hn' }))
  })
})
