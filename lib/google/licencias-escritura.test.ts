import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import { asignarLicencia, quitarLicencia } from './licencias-escritura'
import { ErrorGoogle } from './directorio'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const ok = () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response
const falla = (status: number, cuerpo: unknown) =>
  ({ ok: false, status, json: async () => cuerpo }) as unknown as Response

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => vi.unstubAllGlobals())

describe('asignarLicencia', () => {
  it('manda POST con el userId en el cuerpo', async () => {
    fetchMock.mockResolvedValue(ok())

    await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://licensing.googleapis.com/apps/licensing/v1/product/Google-Apps/sku/1010020020/user')
    expect((init as RequestInit).method).toBe('POST')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ userId: 'ana.paz@mpl.hn' })
  })

  it('manda el token del tenant en la cabecera', async () => {
    fetchMock.mockResolvedValue(ok())

    await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')

    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1')
  })

  // Review Focus 1: el rechazo por falta de puestos tiene que explicar que el total del portal
  // es declarado y puede estar viejo.
  it('el rechazo por falta de puestos nombra el total declarado', async () => {
    fetchMock.mockResolvedValue(falla(412, {
      error: { code: 412, message: 'Precondition failed', errors: [{ reason: 'conditionNotMet' }] },
    }))

    const error = await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)

    expect((error as ErrorGoogle).message).toMatch(/puestos/i)
    expect((error as ErrorGoogle).message).toMatch(/total/i)
    expect((error as ErrorGoogle).message).toMatch(/desactualizado/i)
  })

  // Falla cerrado: un 412 que no trae la razón esperada NO se presenta como "sin puestos". Si lo
  // hiciera, mandaría al operador a contar asientos por un problema que no tiene nada que ver.
  it('un 412 con otra razón NO sale como falta de puestos', async () => {
    fetchMock.mockResolvedValue(falla(412, {
      error: { code: 412, message: 'Precondition failed', errors: [{ reason: 'otraCosa' }] },
    }))

    const error = await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)

    expect(error).toBeInstanceOf(ErrorGoogle)
    expect((error as ErrorGoogle).status).toBe(412)
    expect((error as ErrorGoogle).message).not.toMatch(/puestos/i)
    expect((error as ErrorGoogle).message).toMatch(/dos pasos/i)
  })

  // La otra mitad del criterio estrecho: `conditionNotMet` es una razón genérica de Google y puede
  // venir con otros códigos. Con otro status NO es falta de puestos.
  it.each([400, 403])('conditionNotMet con status %i NO sale como falta de puestos', async (status) => {
    fetchMock.mockResolvedValue(falla(status, {
      error: { code: status, message: 'Algo falló', errors: [{ reason: 'conditionNotMet' }] },
    }))

    const error = await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)

    expect(error).toBeInstanceOf(ErrorGoogle)
    expect((error as ErrorGoogle).status).toBe(status)
    expect((error as ErrorGoogle).message).not.toMatch(/puestos/i)
  })

  it('un 412 sin razón tampoco sale como falta de puestos', async () => {
    fetchMock.mockResolvedValue(falla(412, { error: { code: 412, message: 'Precondition failed' } }))

    const error = await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)

    expect((error as ErrorGoogle).message).not.toMatch(/puestos/i)
  })

  it('el rechazo por falta de puestos es un ErrorGoogle que conserva el status', async () => {
    fetchMock.mockResolvedValue(falla(412, {
      error: { code: 412, message: 'Precondition failed', errors: [{ reason: 'conditionNotMet' }] },
    }))

    const error = await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)

    expect(error).toBeInstanceOf(ErrorGoogle)
    expect((error as ErrorGoogle).status).toBe(412)
    // El status solo no distingue esta rama de la genérica (también devuelve ErrorGoogle(412)).
    expect((error as ErrorGoogle).message).toMatch(/puestos/i)
  })

  it('cualquier otro error llega con el texto crudo de Google', async () => {
    fetchMock.mockResolvedValue(falla(500, { error: { code: 500, message: 'Boom' } }))

    await expect(asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/Boom/)
  })

  it('un 403 se traduce a la falta de delegación, no se traga', async () => {
    fetchMock.mockResolvedValue(falla(403, { error: { code: 403, message: 'Forbidden' } }))

    await expect(asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/delegación/)
  })

  // Contraparte de quitarLicencia: ahí el 404 es el resultado deseado; acá un `return` silencioso
  // le diría al operador que la licencia se asignó cuando no pasó nada.
  it('un 404 al asignar lanza ErrorGoogle: no se perdona', async () => {
    fetchMock.mockResolvedValue(falla(404, {
      error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] },
    }))

    const error = await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)

    expect(error).toBeInstanceOf(ErrorGoogle)
    expect((error as ErrorGoogle).status).toBe(404)
  })

  it('si falla la red, el error llega a quien llamó', async () => {
    fetchMock.mockRejectedValue(new Error('fetch failed'))

    await expect(asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/fetch failed/)
  })

  it('si la respuesta de error no es JSON, igual lanza', async () => {
    fetchMock.mockResolvedValue({
      ok: false, status: 502, json: async () => { throw new Error('no es json') },
    } as unknown as Response)

    await expect(asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/502/)
  })
})

describe('quitarLicencia', () => {
  it('manda DELETE con el correo escapado en la ruta', async () => {
    fetchMock.mockResolvedValue(ok())

    await quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://licensing.googleapis.com/apps/licensing/v1/product/Google-Apps/sku/1010020020/user/ana.paz%40mpl.hn')
    expect((init as RequestInit).method).toBe('DELETE')
  })

  it('quitar una licencia que no tiene no es un error', async () => {
    fetchMock.mockResolvedValue(falla(404, {
      error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] },
    }))

    await expect(quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')).resolves.toBeUndefined()
  })

  it('cualquier otro fallo al quitar sí lanza', async () => {
    fetchMock.mockResolvedValue(falla(500, { error: { code: 500, message: 'Boom' } }))

    await expect(quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/Boom/)
  })
})
