import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

const tokenPara = vi.fn()
vi.mock('./cliente', () => ({ tokenPara: (...args: unknown[]) => tokenPara(...args) }))

import { crearEvento, borrarEvento, type EventoCalendario } from './calendario'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const TOKEN = 'ya29.tok-secreto-de-prueba'
const CORREO = 'ana.paz@mpl.hn'
/** Un uuid v4 sin guiones: base32hex válido. */
const ID_CLIENTE = '3b241101e2bb42558caf4136c566a962'
/** Texto que Google podría devolver en el cuerpo: nunca debe aparecer en un error del portal. */
const SECRETO_DEL_CUERPO = 'detalle-interno-de-google-7f3a'

const respuesta = (status: number, cuerpo?: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (cuerpo === undefined) throw new Error('sin cuerpo')
      return cuerpo
    },
  }) as unknown as Response

const VACACIONES: EventoCalendario = {
  titulo: 'Vacaciones',
  diaCompleto: { desde: '2026-11-02', hasta: '2026-11-04' },
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  tokenPara.mockReset()
  tokenPara.mockResolvedValue(TOKEN)
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const cuerpoEnviado = () => JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)

describe('crearEvento', () => {
  it('escribe en el calendario del propietario, con su token suplantado', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toEqual({ ok: true, id: 'ev-1' })
    expect(tokenPara).toHaveBeenCalledWith(TENANT, CORREO)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events')
    expect((init as RequestInit).method).toBe('POST')
    // Sin Content-Type, Calendar no lee el cuerpo como JSON.
    expect((init as RequestInit).headers).toEqual({
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    })
  })

  // Idempotencia frente a los reintentos de la cola: el id lo fija el portal, y si el primer
  // intento sí llegó a Google, el segundo recibe 409 y cuenta como creado.
  it('con idCliente lo manda como id del evento', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: ID_CLIENTE }))

    const r = await crearEvento({
      tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES, idCliente: ID_CLIENTE,
    })

    expect(r).toEqual({ ok: true, id: ID_CLIENTE })
    expect(cuerpoEnviado()).toEqual({
      id: ID_CLIENTE,
      summary: 'Vacaciones',
      start: { date: '2026-11-02' },
      end: { date: '2026-11-05' },
    })
  })

  // El personal lleva el motivo: en dominios donde los compañeros ven "todos los detalles" de los
  // calendarios ajenos, sin `visibility: 'private'` lo verían.
  it('un evento privado se manda con visibility private', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({
      tenant: TENANT, propietario: CORREO, calendarId: 'primary',
      evento: { ...VACACIONES, descripcion: 'Motivo', privado: true },
    })

    expect(cuerpoEnviado()).toEqual({
      summary: 'Vacaciones',
      description: 'Motivo',
      visibility: 'private',
      start: { date: '2026-11-02' },
      end: { date: '2026-11-05' },
    })
  })

  it('sin privado (o en false) el cuerpo no lleva visibility', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: { ...VACACIONES, privado: false } })
    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    for (const [, init] of fetchMock.mock.calls) {
      expect(JSON.parse((init as RequestInit).body as string)).not.toHaveProperty('visibility')
    }
  })

  it('sin idCliente el cuerpo no lleva id', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(cuerpoEnviado()).not.toHaveProperty('id')
  })

  it('con idCliente, el 409 (ese id ya existe) cuenta como creado', async () => {
    fetchMock.mockResolvedValue(respuesta(409, { error: {
      code: 409, message: 'The requested identifier already exists.',
      errors: [{ domain: 'global', reason: 'duplicate' }],
    } }))

    const r = await crearEvento({
      tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES, idCliente: ID_CLIENTE,
    })

    expect(r).toEqual({ ok: true, id: ID_CLIENTE })
  })

  it('sin idCliente, un 409 sigue siendo un fallo', async () => {
    fetchMock.mockResolvedValue(respuesta(409, { error: { code: 409, errors: [{ reason: 'duplicate' }] } }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
  })

  it.each([
    ['cinco caracteres', 'a0v9b'],
    ['1024 caracteres', 'a'.repeat(1024)],
    ['un uuid sin guiones', '0f8fad5bd9cb469fa16570867728950e'],
  ])('acepta un idCliente base32hex: %s', async (_caso, id) => {
    fetchMock.mockResolvedValue(respuesta(200, { id }))

    const r = await crearEvento({
      tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES, idCliente: id,
    })

    expect(r).toEqual({ ok: true, id })
    expect(cuerpoEnviado().id).toBe(id)
  })

  it.each([
    ['cuatro caracteres', 'a0v9'],
    ['1025 caracteres', 'a'.repeat(1025)],
    ['una letra fuera de base32hex', 'abcdw'],
    ['mayúsculas', 'ABCDE'],
    ['un uuid con guiones', '0f8fad5b-d9cb-469f-a165-70867728950e'],
    ['vacío', ''],
  ])('rechaza un idCliente inválido sin llamar a la red: %s', async (_caso, id) => {
    const r = await crearEvento({
      tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES, idCliente: id,
    })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
    expect(tokenPara).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('recorta el título a 1024 y la descripción a 8000 caracteres', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: {
      ...VACACIONES, titulo: 't'.repeat(1030), descripcion: 'd'.repeat(8010),
    } })

    expect(cuerpoEnviado().summary).toBe('t'.repeat(1024))
    expect(cuerpoEnviado().description).toBe('d'.repeat(8000))
  })

  it.each(['', '   '])('rechaza un título vacío sin llamar a la red: %j', async (titulo) => {
    const r = await crearEvento({
      tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: { ...VACACIONES, titulo },
    })

    expect(r).toEqual({ ok: false, error: 'El evento necesita un título.', sinPermiso: false })
    expect(tokenPara).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // El motivo de scope solo vale con 401/403: un 500 es un fallo de Google, no de autorización.
  it('un 500 con motivo insufficientPermissions no es sinPermiso', async () => {
    fetchMock.mockResolvedValue(respuesta(500, { error: {
      code: 500, errors: [{ reason: 'insufficientPermissions' }],
      details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }],
    } }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
  })

  it('codifica el id del calendario compartido en la ruta', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({
      tenant: TENANT, propietario: TENANT.admin_subject,
      calendarId: 'c_ausencias/mpl@group.calendar.google.com', evento: VACACIONES,
    })

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://www.googleapis.com/calendar/v3/calendars/c_ausencias%2Fmpl%40group.calendar.google.com/events',
    )
  })

  it('el evento de día completo manda fin exclusivo', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: {
      titulo: 'Vacaciones', descripcion: 'Aprobadas por RRHH',
      diaCompleto: { desde: '2026-11-02', hasta: '2026-11-04' },
    } })

    expect(cuerpoEnviado()).toEqual({
      summary: 'Vacaciones',
      description: 'Aprobadas por RRHH',
      start: { date: '2026-11-02' },
      end: { date: '2026-11-05' },
    })
  })

  it.each([
    ['fin de mes', '2026-11-30', '2026-12-01'],
    ['fin de año', '2026-12-31', '2027-01-01'],
    ['febrero bisiesto', '2028-02-28', '2028-02-29'],
    ['fin de febrero bisiesto', '2028-02-29', '2028-03-01'],
    ['fin de febrero común', '2027-02-28', '2027-03-01'],
  ])('el fin exclusivo cruza bien el %s', async (_caso, hasta, fin) => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: {
      titulo: 'Vacaciones', diaCompleto: { desde: hasta, hasta },
    } })

    expect(cuerpoEnviado().end).toEqual({ date: fin })
  })

  it('el evento con hora manda la zona de Honduras', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'ev-1' }))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: {
      titulo: 'Diligencia personal',
      conHora: { dia: '2026-11-03', horaDesde: '10:00', horaHasta: '12:30:00' },
    } })

    expect(cuerpoEnviado()).toEqual({
      summary: 'Diligencia personal',
      start: { dateTime: '2026-11-03T10:00:00', timeZone: 'America/Tegucigalpa' },
      end: { dateTime: '2026-11-03T12:30:00', timeZone: 'America/Tegucigalpa' },
    })
  })

  it.each<[string, EventoCalendario]>([
    ['sin día completo ni hora', { titulo: 'X' }],
    ['con día completo y con hora a la vez', {
      titulo: 'X', diaCompleto: { desde: '2026-11-02', hasta: '2026-11-02' },
      conHora: { dia: '2026-11-02', horaDesde: '10:00', horaHasta: '11:00' },
    }],
    ['una fecha que no existe', { titulo: 'X', diaCompleto: { desde: '2026-02-30', hasta: '2026-03-01' } }],
    ['una fecha con otro formato', { titulo: 'X', diaCompleto: { desde: '02/11/2026', hasta: '2026-11-03' } }],
    ['hasta antes que desde', { titulo: 'X', diaCompleto: { desde: '2026-11-04', hasta: '2026-11-02' } }],
    ['una hora inválida', { titulo: 'X', conHora: { dia: '2026-11-03', horaDesde: '25:00', horaHasta: '26:00' } }],
    ['hora de fin igual a la de inicio', { titulo: 'X', conHora: { dia: '2026-11-03', horaDesde: '10:00', horaHasta: '10:00' } }],
    ['un día con hora que no existe', { titulo: 'X', conHora: { dia: '2026-13-01', horaDesde: '10:00', horaHasta: '11:00' } }],
  ])('rechaza un evento mal armado sin llamar a Google: %s', async (_caso, evento) => {
    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
    expect(tokenPara).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // La respuesta real de Calendar cuando el token no trae el scope: 403 PERMISSION_DENIED con
  // `insufficientPermissions` y el ErrorInfo `ACCESS_TOKEN_SCOPE_INSUFFICIENT`.
  it('403 de scope no autorizado devuelve sinPermiso', async () => {
    fetchMock.mockResolvedValue(respuesta(403, { error: {
      code: 403, message: `Request had insufficient authentication scopes. ${SECRETO_DEL_CUERPO}`,
      status: 'PERMISSION_DENIED',
      errors: [{ message: 'Insufficient Permission', domain: 'global', reason: 'insufficientPermissions' }],
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }],
    } }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: true })
  })

  it('el motivo insufficientPermissions basta aunque falte el ErrorInfo', async () => {
    fetchMock.mockResolvedValue(respuesta(403, { error: {
      code: 403, errors: [{ domain: 'global', reason: 'insufficientPermissions' }],
    } }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: true })
  })

  it('el ErrorInfo de scope insuficiente basta aunque falte el motivo viejo', async () => {
    fetchMock.mockResolvedValue(respuesta(403, { error: {
      code: 403, status: 'PERMISSION_DENIED',
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }],
    } }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: true })
  })

  // Con delegación de dominio, un scope que el admin no autorizó hace fallar el TOKEN, antes de
  // llegar a Calendar: google-auth-library lanza con `response.data.error = 'unauthorized_client'`.
  it('el token rechazado con unauthorized_client devuelve sinPermiso sin llamar a Calendar', async () => {
    tokenPara.mockRejectedValue(Object.assign(
      new Error(`unauthorized_client: Client is unauthorized to retrieve access tokens using this method. ${SECRETO_DEL_CUERPO}`),
      { response: { status: 401, data: { error: 'unauthorized_client', error_description: SECRETO_DEL_CUERPO } } },
    ))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // Un 403 que NO es de scope (por ejemplo, el admin no tiene escritura en el calendario
  // compartido) no debe apagar el módulo entero: es un error de ese calendario.
  it('un 403 sin motivo de scope no es sinPermiso', async () => {
    fetchMock.mockResolvedValue(respuesta(403, { error: {
      code: 403, message: 'You need to have writer access to this calendar.',
      errors: [{ domain: 'calendar', reason: 'requiredAccessLevel' }],
    } }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
  })

  // Un colaborador que no existe en el dominio da `invalid_grant` al pedir el token: es un
  // problema de esa persona, no de la autorización del módulo.
  it('otro fallo al pedir el token no es sinPermiso', async () => {
    tokenPara.mockRejectedValue(Object.assign(new Error('invalid_grant: Invalid email or User ID'), {
      response: { status: 400, data: { error: 'invalid_grant', error_description: 'Invalid email or User ID' } },
    }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('una respuesta sin id es un fallo', async () => {
    fetchMock.mockResolvedValue(respuesta(200, {}))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
  })

  it('un corte de red es un fallo, no una excepción', async () => {
    fetchMock.mockRejectedValue(new Error(`fetch failed ${TOKEN}`))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r).toMatchObject({ ok: false, sinPermiso: false })
    expect(JSON.stringify(r)).not.toContain(TOKEN)
  })
})

describe('tiempo máximo de cada llamada a Calendar', () => {
  it('crear y borrar mandan un AbortSignal de 10 s', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    fetchMock.mockResolvedValueOnce(respuesta(200, { id: 'ev-1' })).mockResolvedValueOnce(respuesta(204))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })
    await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    expect(timeout.mock.calls).toEqual([[10_000], [10_000]])
    const senales = timeout.mock.results.map(r => r.value)
    expect(fetchMock.mock.calls.map(([, init]) => (init as RequestInit).signal)).toEqual(senales)
    expect(senales[0]).toBeInstanceOf(AbortSignal)
    timeout.mockRestore()
  })

  it('una llamada que vence es un fallo de red reintentable, con texto fijo', async () => {
    const vencida = Object.assign(new Error(`The operation was aborted due to timeout ${TOKEN}`), { name: 'TimeoutError' })
    fetchMock.mockRejectedValue(vencida)

    const c = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })
    const b = await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    expect(c).toEqual({ ok: false, error: 'No se pudo conectar con Google Calendar.', sinPermiso: false })
    expect(b).toEqual({ ok: false, error: 'No se pudo conectar con Google Calendar.' })
  })
})

describe('borrarEvento', () => {
  it('borra el evento del calendario del propietario', async () => {
    fetchMock.mockResolvedValue(respuesta(204))

    const r = await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev/1' })

    expect(r).toEqual({ ok: true })
    expect(tokenPara).toHaveBeenCalledWith(TENANT, CORREO)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events/ev%2F1')
    expect((init as RequestInit).method).toBe('DELETE')
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${TOKEN}` })
  })

  it.each([404, 410])('%i al borrar cuenta como borrado', async (status) => {
    fetchMock.mockResolvedValue(respuesta(status, { error: { code: status, message: 'Not Found' } }))

    const r = await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    expect(r).toEqual({ ok: true })
  })

  it('otro fallo al borrar se informa', async () => {
    fetchMock.mockResolvedValue(respuesta(500, { error: { code: 500, message: 'Backend Error' } }))

    const r = await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    expect(r).toMatchObject({ ok: false })
  })

  it('un fallo al pedir el token se informa sin lanzar', async () => {
    tokenPara.mockRejectedValue(new Error('unauthorized_client: x'))

    const r = await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    expect(r).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('ningún mensaje de error incluye el token', () => {
  const CUERPO_RUIDOSO = (status: number) => ({ error: {
    code: status, message: `${SECRETO_DEL_CUERPO} ${TOKEN} ${CORREO}`,
    errors: [{ reason: 'backendError', message: SECRETO_DEL_CUERPO }],
  } })

  const limpio = (texto: string) => {
    expect(texto).not.toContain(TOKEN)
    expect(texto).not.toContain(SECRETO_DEL_CUERPO)
    expect(texto).not.toContain(CORREO)
    expect(texto).not.toMatch(/ana\.paz/i)
  }

  it.each([400, 401, 403, 404, 409, 500, 503])('crear con %i', async (status) => {
    fetchMock.mockResolvedValue(respuesta(status, CUERPO_RUIDOSO(status)))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.length).toBeGreaterThan(0)
      limpio(r.error)
    }
  })

  it.each([400, 401, 403, 500])('borrar con %i', async (status) => {
    fetchMock.mockResolvedValue(respuesta(status, CUERPO_RUIDOSO(status)))

    const r = await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.length).toBeGreaterThan(0)
      limpio(r.error)
    }
  })

  it('crear con el token rechazado', async () => {
    tokenPara.mockRejectedValue(Object.assign(new Error(`unauthorized_client: ${SECRETO_DEL_CUERPO} ${CORREO}`), {
      response: { data: { error: 'unauthorized_client', error_description: SECRETO_DEL_CUERPO } },
    }))

    const r = await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })

    expect(r.ok).toBe(false)
    if (!r.ok) limpio(r.error)
  })

  it('borrar con el token rechazado', async () => {
    tokenPara.mockRejectedValue(new Error(`invalid_grant: ${SECRETO_DEL_CUERPO} ${CORREO}`))

    const r = await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    expect(r.ok).toBe(false)
    if (!r.ok) limpio(r.error)
  })

  it('no escribe nada en la consola', async () => {
    const espias = (['log', 'info', 'warn', 'error', 'debug'] as const)
      .map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    fetchMock.mockResolvedValue(respuesta(500, CUERPO_RUIDOSO(500)))

    await crearEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', evento: VACACIONES })
    await borrarEvento({ tenant: TENANT, propietario: CORREO, calendarId: 'primary', eventId: 'ev-1' })

    for (const e of espias) {
      expect(e).not.toHaveBeenCalled()
      e.mockRestore()
    }
  })
})
