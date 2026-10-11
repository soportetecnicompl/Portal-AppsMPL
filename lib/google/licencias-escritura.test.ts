import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import { asignarLicencia, quitarLicencia } from './licencias-escritura'
import { ErrorGoogle } from './directorio'
import { leerAsignacionesOFallar } from './licencias'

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
    // Cae al texto crudo de Google: no a un mensaje de otra operación.
    expect((error as ErrorGoogle).message).toBe('Google respondió 412: Precondition failed')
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
  it('manda DELETE con el correo escapado en la ruta, y devuelve true: quitó algo', async () => {
    fetchMock.mockResolvedValue(ok())

    expect(await quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')).toBe(true)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://licensing.googleapis.com/apps/licensing/v1/product/Google-Apps/sku/1010020020/user/ana.paz%40mpl.hn')
    expect((init as RequestInit).method).toBe('DELETE')
  })

  // `false` y no `undefined`: quien escribe la bitácora tiene que distinguir "quité algo" de "no había nada".
  it('quitar una licencia que no tiene no es un error, y devuelve false: no quitó nada', async () => {
    fetchMock.mockResolvedValue(falla(404, {
      error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] },
    }))

    await expect(quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')).resolves.toBe(false)
  })

  it('cualquier otro fallo al quitar sí lanza', async () => {
    fetchMock.mockResolvedValue(falla(500, { error: { code: 500, message: 'Boom' } }))

    await expect(quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/Boom/)
  })
})

// Si la promesa resuelve, el caso falla: estos tests existen para ver el error.
const alResolver = (): never => { throw new Error('se esperaba que lanzara') }

// Los mensajes de `traducirError` se escribieron para operaciones de CUENTA. En una licencia son
// falsos, y este módulo traduce los suyos. Una fila por caso de la tabla de mensajes.
describe('mensajes de error de licencias', () => {
  const asignar = (status: number, razon?: string, mensaje = 'Detalle de Google') => {
    fetchMock.mockResolvedValue(falla(status, {
      error: { code: status, message: mensaje, ...(razon ? { errors: [{ reason: razon }] } : {}) },
    }))
    return asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').then(alResolver, (e) => e as ErrorGoogle)
  }

  it('409 duplicate: ya tiene esa licencia, dicho en términos de licencia', async () => {
    const error = await asignar(409, 'duplicate')
    expect(error.status).toBe(409)
    expect(error.message).toBe('Esa persona ya tiene esa licencia asignada.')
  })

  it('412 duplicate: ya tiene esa licencia y no se confunde con falta de puestos', async () => {
    const error = await asignar(412, 'duplicate')
    expect(error.status).toBe(412)
    expect(error.message).toBe('Esa persona ya tiene esa licencia asignada.')
  })

  it('412 limitExceeded: texto crudo de Google, no verificación en dos pasos', async () => {
    const error = await asignar(412, 'limitExceeded', 'Limit exceeded')
    expect(error.message).toBe('Google respondió 412: Limit exceeded')
  })

  it('404 al asignar: nombra las dos causas posibles sin afirmar ninguna', async () => {
    const error = await asignar(404, 'notFound', 'Not Found')
    expect(error.status).toBe(404)
    expect(error.message).toMatch(/SKU/)
    expect(error.message).toMatch(/cuenta/i)
    expect(error.message).toMatch(/mpl\.hn/)
    expect(error.message).not.toMatch(/^Esa cuenta no existe/)
  })

  it('403: la delegación del dominio, que es el error real de un tenant sin configurar', async () => {
    const error = await asignar(403, undefined, 'Forbidden')
    expect(error.message).toMatch(/delegación de todo el dominio/)
    expect(error.message).toMatch(/mpl\.hn/)
  })

  it('sin detalle de Google, igual dice que no hubo detalle', async () => {
    fetchMock.mockResolvedValue(falla(500, null))
    const error = await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)
    expect(error.message).toBe('Google respondió 500: sin detalle')
  })

  // Lo que vuelve solo si alguien "unifica" los traductores: ningún mensaje de una operación de
  // licencia puede hablar de dos pasos, códigos de respaldo ni de que ya existe una cuenta.
  describe('nunca usa los mensajes de las operaciones de cuenta', () => {
    const PROHIBIDO = /dos pasos|códigos de respaldo|Ya existe una cuenta/i
    const STATUS = [400, 401, 403, 404, 409, 412, 429, 500]
    const RAZONES = [undefined, 'duplicate', 'limitExceeded', 'conditionNotMet', 'notFound', 'otraCosa']

    it('asignarLicencia, en toda combinación de status y razón', async () => {
      for (const status of STATUS) {
        for (const razon of RAZONES) {
          const error = await asignar(status, razon, 'Algo sobre 2SV y password')
          expect(error.message, `status ${status}, razón ${razon}`).not.toMatch(PROHIBIDO)
        }
      }
    })

    // La tercera operación de licencia: sin esta fila, `leerAsignacionesOFallar` usó el traductor de
    // cuentas y nadie se enteró, porque el barrido sólo miraba las dos escrituras.
    it('leerAsignacionesOFallar, en toda combinación de status y razón', async () => {
      for (const status of STATUS) {
        for (const razon of RAZONES) {
          fetchMock.mockResolvedValue(falla(status, {
            error: { code: status, message: 'Algo sobre 2SV y password', ...(razon ? { errors: [{ reason: razon }] } : {}) },
          }))
          const error = await leerAsignacionesOFallar(TENANT).then(alResolver, (e) => e as ErrorGoogle)
          expect(error.message, `status ${status}, razón ${razon}`).not.toMatch(PROHIBIDO)
        }
      }
    })

    it('quitarLicencia, en toda combinación de status y razón', async () => {
      for (const status of STATUS.filter((s) => s !== 404)) {
        for (const razon of RAZONES) {
          fetchMock.mockResolvedValue(falla(status, {
            error: { code: status, message: 'Algo sobre 2SV y password', ...(razon ? { errors: [{ reason: razon }] } : {}) },
          }))
          const error = await quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').catch((e) => e)
          expect(error.message, `status ${status}, razón ${razon}`).not.toMatch(PROHIBIDO)
        }
      }
    })
  })

  describe('quitarLicencia', () => {
    const quitar = (status: number, razon?: string, mensaje = 'Detalle de Google') => {
      fetchMock.mockResolvedValue(falla(status, {
        error: { code: status, message: mensaje, ...(razon ? { errors: [{ reason: razon }] } : {}) },
      }))
      return quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn').then(alResolver, (e) => e as ErrorGoogle)
    }

    it('403: la delegación del dominio', async () => {
      const error = await quitar(403)
      expect(error.message).toMatch(/delegación de todo el dominio/)
    })

    it('409 duplicate no inventa "ya tiene la licencia": cae al texto crudo', async () => {
      const error = await quitar(409, 'duplicate', 'Conflict')
      expect(error.message).toBe('Google respondió 409: Conflict')
    })

    it('412 cae al texto crudo', async () => {
      const error = await quitar(412, undefined, 'Precondition failed')
      expect(error.message).toBe('Google respondió 412: Precondition failed')
    })
  })
})
