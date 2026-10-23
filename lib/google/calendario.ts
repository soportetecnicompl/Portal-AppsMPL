import 'server-only'
import { tokenPara } from './cliente'
import type { TenantGoogle } from './tipos'

/**
 * Eventos de Google Calendar para las ausencias aprobadas.
 *
 * Nunca lanza: devuelve un resultado. Ningún mensaje lleva el token, el cuerpo de la respuesta de
 * Google ni el correo del propietario — el cuerpo puede repetir el correo o datos del calendario,
 * y estos mensajes terminan en pantallas y en la cola de sincronización.
 */

const BASE = 'https://www.googleapis.com/calendar/v3/calendars'
const ZONA = 'America/Tegucigalpa'

export interface EventoCalendario {
  titulo: string
  descripcion?: string
  /** `hasta` es INCLUSIVO; el fin exclusivo que pide Google lo calcula este módulo. */
  diaCompleto?: { desde: string; hasta: string }
  /** Horas 'HH:MM' u 'HH:MM:SS', en hora de Honduras. */
  conHora?: { dia: string; horaDesde: string; horaHasta: string }
  /**
   * `visibility: 'private'`: solo el dueño del calendario ve el título y la descripción. Lo lleva el
   * evento personal, que tiene el motivo (en un dominio donde se comparten "todos los detalles", los
   * compañeros lo verían). Sin la marca no se manda la clave: queda la visibilidad por defecto.
   */
  privado?: boolean
}

export type ResultadoCrear = { ok: true; id: string } | { ok: false; error: string; sinPermiso: boolean }
export type ResultadoBorrar = { ok: true } | { ok: false; error: string }

/**
 * El `ultimo_error` que deja en la cola un evento que falló por falta del scope. Se exporta porque
 * la pantalla de configuración (Task 15) deriva de él si Calendar está autorizado en una empresa:
 * compararlo con una copia del texto se rompería en silencio el día que alguien lo reescriba.
 */
export const SIN_PERMISO =
  'Google Calendar no está autorizado: el administrador de Google debe autorizar el scope calendar.events en la delegación de todo el dominio.'
const SIN_TOKEN = 'No se pudo obtener acceso al calendario de Google.'
const SIN_RED = 'No se pudo conectar con Google Calendar.'
const EVENTO_INVALIDO = 'El evento no tiene fechas u horas válidas.'
const SIN_TITULO = 'El evento necesita un título.'
const ID_INVALIDO = 'El id del evento no es válido.'

/** Topes de Google para el título y la descripción: se recorta antes de que Google rechace. */
const MAX_TITULO = 1024
const MAX_DESCRIPCION = 8000

/**
 * Tiempo máximo de cada llamada a Calendar. Sin él, un Google colgado deja colgada la función (el
 * `after()` de una acción o el cron). Vencerlo cuenta como un corte de red: fallo reintentable.
 */
const TIEMPO_MAXIMO_MS = 10_000

/** Lo que Calendar acepta como id de evento: base32hex en minúsculas, de 5 a 1024 caracteres. */
const ID_EVENTO = /^[a-v0-9]{5,1024}$/

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/
const HORA = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/

/** La fecha como milisegundos UTC, o `null` si no es una fecha real en formato 'AAAA-MM-DD'. */
function msDeFecha(fecha: string): number | null {
  const m = FECHA.exec(fecha)
  if (!m) return null
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(ms).toISOString().slice(0, 10) === fecha ? ms : null
}

/** 'HH:MM' u 'HH:MM:SS' a 'HH:MM:SS', o `null` si no es una hora válida. */
function horaCompleta(hora: string): string | null {
  const m = HORA.exec(hora)
  return m ? `${m[1]}:${m[2]}:${m[3] ?? '00'}` : null
}

const DIA_MS = 86_400_000

/** El inicio y el fin que espera Google, o `null` si el evento está mal armado. */
function inicioYFin(evento: EventoCalendario): { start: object; end: object } | null {
  const { diaCompleto, conHora } = evento
  if (diaCompleto && !conHora) {
    const desde = msDeFecha(diaCompleto.desde)
    const hasta = msDeFecha(diaCompleto.hasta)
    if (desde === null || hasta === null || hasta < desde) return null
    // Google quiere el fin EXCLUSIVO: el día siguiente al último día de la ausencia.
    const fin = new Date(hasta + DIA_MS).toISOString().slice(0, 10)
    return { start: { date: diaCompleto.desde }, end: { date: fin } }
  }
  if (conHora && !diaCompleto) {
    const desde = horaCompleta(conHora.horaDesde)
    const hasta = horaCompleta(conHora.horaHasta)
    if (msDeFecha(conHora.dia) === null || !desde || !hasta || hasta <= desde) return null
    return {
      start: { dateTime: `${conHora.dia}T${desde}`, timeZone: ZONA },
      end: { dateTime: `${conHora.dia}T${hasta}`, timeZone: ZONA },
    }
  }
  return null
}

/**
 * Google rechazó el TOKEN porque la delegación no autoriza el scope pedido. google-auth-library
 * lanza un GaxiosError con el cuerpo del endpoint de tokens en `response.data`.
 */
function esClienteNoAutorizado(e: unknown): boolean {
  const datos = (e as { response?: { data?: { error?: unknown } } } | null)?.response?.data
  return datos?.error === 'unauthorized_client'
}

/** Calendar respondió que el token no trae el scope necesario. */
function esScopeInsuficiente(status: number, cuerpo: unknown): boolean {
  if (status !== 401 && status !== 403) return false
  const e = (cuerpo as {
    error?: { errors?: { reason?: unknown }[]; details?: { reason?: unknown }[] }
  } | null)?.error
  return (
    (e?.errors ?? []).some(x => x?.reason === 'insufficientPermissions') ||
    (e?.details ?? []).some(x => x?.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')
  )
}

/** Mensaje fijo por status: el cuerpo de Google nunca se copia. */
function mensajeDeStatus(status: number): string {
  if (status === 401 || status === 403) {
    return `Google Calendar rechazó el acceso a ese calendario (${status}).`
  }
  if (status === 404) return 'Google Calendar no encontró ese calendario.'
  return `Google Calendar respondió ${status}.`
}

type Token = { ok: true; token: string } | { ok: false; error: string; sinPermiso: boolean }

async function token(tenant: TenantGoogle, propietario: string): Promise<Token> {
  try {
    return { ok: true, token: await tokenPara(tenant, propietario) }
  } catch (e) {
    return esClienteNoAutorizado(e)
      ? { ok: false, error: SIN_PERMISO, sinPermiso: true }
      : { ok: false, error: SIN_TOKEN, sinPermiso: false }
  }
}

const urlEventos = (calendarId: string) => `${BASE}/${encodeURIComponent(calendarId)}/events`

/**
 * `idCliente` hace idempotente la creación frente a los reintentos: Google usa ese id para el
 * evento, y si un intento anterior ya lo creó responde 409, que aquí cuenta como creado.
 */
export async function crearEvento(args: {
  tenant: TenantGoogle
  propietario: string
  calendarId: string
  evento: EventoCalendario
  idCliente?: string
}): Promise<ResultadoCrear> {
  const { tenant, propietario, calendarId, evento, idCliente } = args
  const titulo = evento.titulo.trim()
  if (!titulo) return { ok: false, error: SIN_TITULO, sinPermiso: false }
  if (idCliente !== undefined && !ID_EVENTO.test(idCliente)) {
    return { ok: false, error: ID_INVALIDO, sinPermiso: false }
  }
  const tiempos = inicioYFin(evento)
  if (!tiempos) return { ok: false, error: EVENTO_INVALIDO, sinPermiso: false }

  const acceso = await token(tenant, propietario)
  if (!acceso.ok) return acceso

  let respuesta: Response
  try {
    respuesta = await fetch(urlEventos(calendarId), {
      method: 'POST',
      headers: { Authorization: `Bearer ${acceso.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(idCliente !== undefined ? { id: idCliente } : {}),
        summary: titulo.slice(0, MAX_TITULO),
        ...(evento.descripcion !== undefined
          ? { description: evento.descripcion.slice(0, MAX_DESCRIPCION) }
          : {}),
        ...(evento.privado === true ? { visibility: 'private' } : {}),
        ...tiempos,
      }),
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    })
  } catch {
    return { ok: false, error: SIN_RED, sinPermiso: false }
  }

  if (respuesta.status === 409 && idCliente !== undefined) return { ok: true, id: idCliente }

  const cuerpo: unknown = await respuesta.json().catch(() => null)
  if (!respuesta.ok) {
    return esScopeInsuficiente(respuesta.status, cuerpo)
      ? { ok: false, error: SIN_PERMISO, sinPermiso: true }
      : { ok: false, error: mensajeDeStatus(respuesta.status), sinPermiso: false }
  }

  const id = (cuerpo as { id?: unknown } | null)?.id
  if (typeof id !== 'string' || !id) {
    return { ok: false, error: 'Google Calendar no devolvió el id del evento.', sinPermiso: false }
  }
  return { ok: true, id }
}

/** Un evento que Google ya no tiene (404) o que ya se borró (410) cuenta como borrado. */
export async function borrarEvento(args: {
  tenant: TenantGoogle
  propietario: string
  calendarId: string
  eventId: string
}): Promise<ResultadoBorrar> {
  const { tenant, propietario, calendarId, eventId } = args

  const acceso = await token(tenant, propietario)
  if (!acceso.ok) return { ok: false, error: acceso.error }

  let respuesta: Response
  try {
    respuesta = await fetch(`${urlEventos(calendarId)}/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${acceso.token}` },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    })
  } catch {
    return { ok: false, error: SIN_RED }
  }

  if (respuesta.ok || respuesta.status === 404 || respuesta.status === 410) return { ok: true }
  return { ok: false, error: mensajeDeStatus(respuesta.status) }
}
