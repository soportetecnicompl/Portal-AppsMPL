import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import {
  crearUsuario, obtenerUsuario, listarUsuarios, actualizarUsuario,
  generarCodigos, cerrarSesiones, ErrorGoogle,
} from './directorio'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const usuario = (correo: string) => ({
  primaryEmail: correo,
  name: { givenName: 'Ana', familyName: 'Paz' },
  suspended: false, isAdmin: false, isDelegatedAdmin: false, isEnrolledIn2Sv: true,
  lastLoginTime: '2026-09-01T12:00:00.000Z', orgUnitPath: '/', creationTime: '2025-01-01T00:00:00.000Z',
})

const ok = (cuerpo: unknown) =>
  ({ ok: true, status: 200, json: async () => cuerpo }) as unknown as Response

const falla = (status: number, cuerpo: unknown) =>
  ({ ok: false, status, json: async () => cuerpo }) as unknown as Response

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('obtenerUsuario', () => {
  it('pega al endpoint del usuario con el token en la cabecera', async () => {
    fetchMock.mockResolvedValue(ok(usuario('ana.paz@mpl.hn')))

    const u = await obtenerUsuario(TENANT, 'ana.paz@mpl.hn')

    expect(u?.primaryEmail).toBe('ana.paz@mpl.hn')
    const [url, opciones] = fetchMock.mock.calls[0]
    expect(url).toBe('https://admin.googleapis.com/admin/directory/v1/users/ana.paz%40mpl.hn')
    expect((opciones as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok-1' })
  })

  // Buscar una cuenta que no existe es la operación normal de la ficha, no un error.
  it('devuelve null en 404 en vez de lanzar', async () => {
    fetchMock.mockResolvedValue(falla(404, { error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] } }))
    expect(await obtenerUsuario(TENANT, 'nadie@mpl.hn')).toBeNull()
  })

  it('un 403 sí lanza, con el mensaje traducido', async () => {
    fetchMock.mockResolvedValue(falla(403, { error: { code: 403, message: 'Not Authorized', errors: [{ reason: 'forbidden' }] } }))
    await expect(obtenerUsuario(TENANT, 'ana.paz@mpl.hn')).rejects.toThrowError(/delegación/)
  })
})

describe('listarUsuarios', () => {
  // Review Focus 3: un tenant con más de 500 cuentas.
  it('pagina hasta agotar nextPageToken', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ users: [usuario('a@mpl.hn')], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(ok({ users: [usuario('b@mpl.hn')], nextPageToken: 'p3' }))
      .mockResolvedValueOnce(ok({ users: [usuario('c@mpl.hn')] }))

    const todos = await listarUsuarios(TENANT)

    expect(todos.map(u => u.primaryEmail)).toEqual(['a@mpl.hn', 'b@mpl.hn', 'c@mpl.hn'])
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[1][0]).toContain('pageToken=p2')
  })

  it('usa customer=my_customer para abarcar los dominios secundarios del tenant', async () => {
    fetchMock.mockResolvedValue(ok({ users: [] }))
    await listarUsuarios(TENANT)
    expect(fetchMock.mock.calls[0][0]).toContain('customer=my_customer')
  })

  it('un tenant sin cuentas devuelve lista vacía, no undefined', async () => {
    fetchMock.mockResolvedValue(ok({}))
    expect(await listarUsuarios(TENANT)).toEqual([])
  })
})

describe('crearUsuario', () => {
  it('manda POST con nombre, correo, contraseña y cambio obligatorio', async () => {
    fetchMock.mockResolvedValue(ok(usuario('ana.paz@mpl.hn')))

    await crearUsuario(TENANT, {
      correo: 'ana.paz@mpl.hn', nombre: 'Ana', apellido: 'Paz',
      contrasena: 'Temporal-123', ou: '/Personal', cambiarAlIngresar: true,
    })

    const [url, opciones] = fetchMock.mock.calls[0]
    expect(url).toBe('https://admin.googleapis.com/admin/directory/v1/users')
    const init = opciones as RequestInit
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({
      primaryEmail: 'ana.paz@mpl.hn',
      name: { givenName: 'Ana', familyName: 'Paz' },
      password: 'Temporal-123',
      changePasswordAtNextLogin: true,
      orgUnitPath: '/Personal',
    })
  })

  // §9: `cambiarAlIngresar` se PROPAGA, no se fija. Los demas tests pasan `true`, asi que un
  // `changePasswordAtNextLogin: true` escrito a mano los dejaba a todos en verde y un alta hecha
  // "sin cambio obligatorio" forzaria el cambio igual, en silencio.
  it('cambiarAlIngresar: false se propaga: la cuenta se crea SIN cambio obligatorio', async () => {
    fetchMock.mockResolvedValue(ok(usuario('ana.paz@mpl.hn')))

    await crearUsuario(TENANT, {
      correo: 'ana.paz@mpl.hn', nombre: 'Ana', apellido: 'Paz',
      contrasena: 'Temporal-123', ou: '/Personal', cambiarAlIngresar: false,
    })

    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(JSON.parse(init.body as string).changePasswordAtNextLogin).toBe(false)
  })

  it('el 409 de duplicado sale traducido', async () => {
    fetchMock.mockResolvedValue(falla(409, { error: { code: 409, message: 'Entity already exists.', errors: [{ reason: 'duplicate' }] } }))
    await expect(crearUsuario(TENANT, {
      correo: 'ana.paz@mpl.hn', nombre: 'Ana', apellido: 'Paz', contrasena: 'x', ou: '/', cambiarAlIngresar: true,
    })).rejects.toThrowError('Ya existe una cuenta con ese correo en mpl.hn')
  })
})

describe('actualizarUsuario', () => {
  it('manda PATCH solo con lo que cambia', async () => {
    fetchMock.mockResolvedValue(ok(usuario('ana.paz@mpl.hn')))
    await actualizarUsuario(TENANT, 'ana.paz@mpl.hn', { suspended: true })

    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body as string)).toEqual({ suspended: true })
  })
})

describe('generarCodigos', () => {
  it('genera y después lee los códigos', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({}))
      .mockResolvedValueOnce(ok({ items: [{ verificationCode: '11111111' }, { verificationCode: '22222222' }] }))

    expect(await generarCodigos(TENANT, 'ana.paz@mpl.hn')).toEqual(['11111111', '22222222'])
    expect(fetchMock.mock.calls[0][0]).toContain('/verificationCodes/generate')
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/verificationCodes$/)
  })

  it('sin 2FA, el error llega traducido', async () => {
    fetchMock.mockResolvedValueOnce(falla(412, { error: { code: 412, message: 'User is not enrolled in 2sv', errors: [{ reason: 'conditionNotMet' }] } }))
    await expect(generarCodigos(TENANT, 'ana.paz@mpl.hn')).rejects.toThrowError(/verificación en dos pasos/)
  })
})

describe('cerrarSesiones', () => {
  it('manda POST a signOut', async () => {
    fetchMock.mockResolvedValue(ok({}))
    await cerrarSesiones(TENANT, 'ana.paz@mpl.hn')
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/signOut$/)
  })
})

describe('ErrorGoogle', () => {
  it('conserva el status para que quien llama pueda decidir', async () => {
    fetchMock.mockResolvedValue(falla(500, { error: { code: 500, message: 'Boom' } }))
    const error = await crearUsuario(TENANT, {
      correo: 'x@mpl.hn', nombre: 'X', apellido: 'Y', contrasena: 'z', ou: '/', cambiarAlIngresar: true,
    }).catch(e => e)
    expect(error).toBeInstanceOf(ErrorGoogle)
    expect((error as ErrorGoogle).status).toBe(500)
  })
})
