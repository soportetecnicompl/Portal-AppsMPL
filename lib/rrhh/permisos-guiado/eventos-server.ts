import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { getEmpresas } from '@/lib/empresas/queries'
import { borrarEvento, crearEvento, SIN_PERMISO, type EventoCalendario } from '@/lib/google/calendario'
import { tenantDeEmpresa } from '@/lib/google/tenants'
import type { TenantGoogle } from '@/lib/google/tipos'
import type { EstadoSolicitud } from '../estados-solicitud'
import { esTipoGuiado, type TipoGuiado } from './etapas'
import { eventosDe, idClienteDe } from './eventos'

/**
 * La cola de eventos de Google Calendar de los permisos guiados (spec §8 y §10b.6).
 *
 * Cada solicitud tiene a lo sumo una fila por destino en `rrhh_eventos_calendario` (unique
 * `(solicitud_id, destino)`): `pendiente` → `creado` (con `google_event_id`) o `error`; al cancelar o
 * rechazar, → `borrar` → `borrado`. `sincronizarEventos` RECONCILIA la solicitud entera con su estado
 * actual: la llaman las acciones con `after()` y el reintento diario, y llamarla dos veces no duplica.
 *
 * ── Nunca dos veces el mismo evento ──
 *  - Antes de llamar a Google la fila se TOMA: `intentos + 1` con la condición de que siga con el
 *    estado y los intentos que se leyeron. Una corrida simultánea que leyó lo mismo no la toma.
 *  - Google recibe un id determinista por fila (`idClienteDe`): si un intento anterior lo creó y no se
 *    llegó a anotar, Google responde 409 y cuenta como creado.
 *  - Si una cancelación tomó la fila mientras Google la creaba (no se puede anotar `creado` y la fila
 *    está en `borrar`/`borrado`), el evento que ESTA corrida acaba de crear se borra en el acto: la
 *    cancelación pudo recibir un 404 porque todavía no existía. Y al final se relee la solicitud: si
 *    ya no está aprobada, se borra lo que quede.
 *
 * ── Quién es el propietario ──
 * Lo decide este módulo, nunca quien llama: el personal es el calendario `primary` del colaborador
 * (su correo del padrón), el compartido es el de `google_calendarios` de la empresa, escrito
 * suplantando a `admin_subject` del tenant. La empresa sale del EMPLEADO de la solicitud.
 *
 * ── Google apagado ──
 * Sin tenant no se hace nada. Sin el scope autorizado (`sinPermiso`) la fila queda en `error` con el
 * texto fijo de `lib/google/calendario.ts` y, en esa corrida, no se intenta nada más de ESA empresa:
 * sus filas no gastan intentos. Las demás empresas siguen.
 *
 * ── Nunca lanza ──
 * Corre después de responder: un fallo no puede tocar la acción. Se registra solo la etapa, con un
 * texto fijo: ni el mensaje de la base, ni el correo, ni el motivo, ni el cuerpo de Google.
 */

/** Intentos por fila; después queda en `error` a la vista de RRHH y el reintento ya no la toma. */
export const MAX_INTENTOS = 8
/**
 * Filas por corrida del reintento, como máximo. Por debajo del `max_rows` de PostgREST (1000): la
 * lectura pide `limit(lote)` y nunca llega recortada; lo que no entra sale en la próxima corrida.
 */
export const MAX_LOTE = 100

/** `ultimo_error` de una fila sin a quién escribirle: sin correo del colaborador o sin calendario. */
export const SIN_DESTINO = 'El evento no tiene a quién escribirse: falta el correo del colaborador o el calendario.'
/** `ultimo_error` de una fila cuya solicitud ya no existe, no es guiada o no tiene persona o datos. */
export const SIN_SOLICITUD = 'La solicitud del evento ya no existe o no se puede llevar al calendario.'

const TABLA = 'rrhh_eventos_calendario' as const
const SUJETO = 'El evento de calendario'
const MAX_ERROR = 500
const TERMINALES: readonly EstadoSolicitud[] = ['cancelada', 'rechazada']
const COLUMNAS_FILA = 'id,solicitud_id,destino,google_event_id,calendar_id,estado,intentos'
const COLUMNAS_SOLICITUD = 'id,employee_id,tipo,estado,flujo,desde,hasta,hora_desde,hora_hasta,motivo,destino'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MENSAJE = '[permisos-guiados] Google Calendar: la sincronización se cortó en la etapa'

type Etapa =
  | 'leer las empresas activas' | 'leer la solicitud' | 'leer la persona' | 'leer el calendario compartido' | 'leer los eventos'
  | 'leer la cola' | 'leer las solicitudes recientes' | 'leer la cola de las recientes' | 'inesperada'

class FalloDeEtapa extends Error {
  constructor(readonly etapa: Etapa) {
    super(etapa)
    this.name = 'FalloDeEtapa'
  }
}

/**
 * La corrida entera no puede empezar: no hay empresas activas, o no se pudieron leer. NO es el fallo de un
 * evento suelto —ese no tumba la corrida—: sin empresas no hay ámbito con el que leer nada. El texto es
 * fijo y no trae nada de la base. `reintentarEventos` y `barrerSolicitudesSinEventos` lo devuelven en
 * `errorDeCorrida` para que el cron responda 500 en vez de un 200 con ceros.
 */
class CorridaImposible extends FalloDeEtapa {
  constructor(readonly mensaje: string) {
    super('leer las empresas activas')
    this.name = 'CorridaImposible'
  }
}

export const SIN_EMPRESAS_ACTIVAS =
  'No hay empresas activas, así que la cola de Google Calendar no puede correr. Es un problema de ' +
  'configuración (rrhh_empresas), no de un evento: activá al menos una empresa.'
export const EMPRESAS_ILEGIBLES =
  'No se pudieron leer las empresas activas, así que la cola de Google Calendar no pudo empezar.'

/** Solo la etapa: nunca el texto de la excepción, que puede traer el mensaje de la base. */
function registrar(e: unknown) {
  console.error(MENSAJE, e instanceof FalloDeEtapa ? e.etapa : 'inesperada')
}

type Destino = 'personal' | 'compartido'
type EstadoFila = 'pendiente' | 'creado' | 'borrar' | 'borrado' | 'error'

interface FilaEvento {
  id: string
  solicitud_id: string
  destino: Destino
  google_event_id: string | null
  calendar_id: string | null
  estado: EstadoFila
  intentos: number
}

interface Solicitud {
  id: string
  employee_id: string
  tipo: TipoGuiado
  estado: EstadoSolicitud
  desde: string
  hasta: string
  hora_desde: string | null
  hora_hasta: string | null
  motivo: string | null
  destino: string | null
}

interface Persona {
  empresaId: string
  /** En minúsculas; `null` si no tiene: entonces no hay calendario personal que escribir. */
  correo: string | null
  nombre: string
}

interface Contexto {
  db: ClienteConAmbito
  tenant: TenantGoogle
  persona: Persona
}

const ahora = () => new Date().toISOString()

/**
 * El ámbito del grupo: las empresas ACTIVAS. La cola corre sin sesión, así que no hay ámbito que
 * resolver; con esta lista entra por `clienteConAmbito` como el resto. Una solicitud de una empresa
 * desactivada queda fuera (no se lee, y la cola la trata como imposible).
 *
 * Sin empresas activas, o si la lectura falla, lanza `CorridaImposible` (un `FalloDeEtapa`): este módulo
 * nunca lanza hacia afuera y no registra el mensaje de la base. `sincronizarEventos` (una solicitud, tras
 * una acción) lo traga como cualquier etapa; el cron lo ve antes, en `iniciarCorrida`.
 */
async function ambitoDelGrupo(): Promise<Ambito> {
  let ids: string[]
  try {
    ids = (await getEmpresas()).map(e => e.id)
  } catch {
    throw new CorridaImposible(EMPRESAS_ILEGIBLES)
  }
  if (ids.length === 0) throw new CorridaImposible(SIN_EMPRESAS_ACTIVAS)
  return ambitoVarias(ids)
}

/**
 * El ámbito con el que arranca una corrida del cron, o el motivo por el que no puede arrancar. Se
 * resuelve ANTES de leer nada: una corrida que no procesa nada y no se queja no se nota durante meses.
 * Se registra solo la etapa (como todo en este módulo) y el motivo viaja en el resultado.
 */
async function iniciarCorrida(): Promise<{ grupo: Ambito } | { errorDeCorrida: string }> {
  try {
    return { grupo: await ambitoDelGrupo() }
  } catch (e) {
    if (!(e instanceof CorridaImposible)) throw e
    registrar(e)
    return { errorDeCorrida: e.mensaje }
  }
}

/** La solicitud guiada (`flujo = 2`), o `null`. Las de la vía de siempre no van a Google. */
async function leerSolicitud(grupo: Ambito, id: string): Promise<Solicitud | null> {
  const { data, error } = await clienteConAmbito(grupo)
    .tabla('rrhh_solicitudes', COLUMNAS_SOLICITUD).eq('id', id).maybeSingle()
  if (error) throw new FalloDeEtapa('leer la solicitud')
  const s = data as (Omit<Solicitud, 'tipo'> & { tipo: string; flujo: number }) | null
  if (!s || s.id !== id || s.flujo !== 2 || !esTipoGuiado(s.tipo)) return null
  return s as Solicitud
}

/**
 * La empresa, el correo y el nombre de la persona de la solicitud, SIN ámbito: la cola corre sin
 * sesión, y es esta lectura la que decide la empresa (el ámbito) de todo lo demás. Exenta en
 * `lib/empresas/tablas.ts`. El id sale de la solicitud, nunca de quien llama.
 */
async function leerPersona(employeeId: string): Promise<Persona | null> {
  const { data, error } = await getSupabase()
    .from('employees').select('id,empresa_id,email,first_name,last_name').eq('id', employeeId).maybeSingle()
  if (error) throw new FalloDeEtapa('leer la persona')
  const e = data as {
    id: string; empresa_id: string | null; email: string | null; first_name: string | null; last_name: string | null
  } | null
  if (!e || e.id !== employeeId || !e.empresa_id) return null
  return {
    empresaId: e.empresa_id,
    correo: (e.email ?? '').trim().toLowerCase() || null,
    nombre: `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim(),
  }
}

/** El id del calendario compartido de la empresa, o `null` si no hay uno activo. */
async function calendarioCompartido(ctx: Contexto): Promise<string | null> {
  const { data, error } = await ctx.db.tabla('google_calendarios', 'empresa_id,calendar_id,activo')
  if (error) throw new FalloDeEtapa('leer el calendario compartido')
  const fila = ((data ?? []) as { empresa_id: string; calendar_id: string | null; activo: boolean }[])
    .find(f => f.empresa_id === ctx.persona.empresaId && f.activo === true)
  return fila?.calendar_id?.trim() || null
}

async function leerFilas(ctx: Contexto, solicitudId: string): Promise<FilaEvento[]> {
  const { data, error } = await ctx.db.tabla(TABLA, COLUMNAS_FILA).eq('solicitud_id', solicitudId)
  if (error) throw new FalloDeEtapa('leer los eventos')
  return ((data ?? []) as FilaEvento[]).filter(f => f.solicitud_id === solicitudId)
}

/** Escribe la fila solo si sigue como se leyó. Devuelve si escribió. */
async function escribirSiSigue(
  ctx: Contexto, fila: FilaEvento, cambios: Record<string, unknown>, condiciones: Record<string, string>,
): Promise<boolean> {
  return (await ctx.db.escribir(TABLA, fila.id, { ...cambios, actualizado_el: ahora() }, SUJETO, condiciones)) === null
}

/** Toma la fila para esta corrida (`intentos + 1`). Si otra corrida la tomó primero, no se toca. */
function tomar(ctx: Contexto, fila: FilaEvento): Promise<boolean> {
  return escribirSiSigue(ctx, fila, { intentos: fila.intentos + 1 }, {
    estado: fila.estado, intentos: String(fila.intentos),
  })
}

/** La condición de una fila ya tomada por esta corrida. */
const tomada = (fila: FilaEvento) => ({ estado: fila.estado, intentos: String(fila.intentos + 1) })

function propietarioDe(ctx: Contexto, fila: FilaEvento): string | null {
  return fila.destino === 'personal' ? ctx.persona.correo : ctx.tenant.admin_subject
}

/**
 * Una fila sin propietario o sin calendario no se puede mandar a Google: gasta un intento con un error
 * fijo (una `pendiente` pasa a `error`) para que llegue al tope y salga de la cola en vez de rotar.
 */
async function sinDestino(ctx: Contexto, fila: FilaEvento): Promise<void> {
  await escribirSiSigue(ctx, fila, {
    intentos: fila.intentos + 1, ultimo_error: SIN_DESTINO, ...(fila.estado === 'pendiente' ? { estado: 'error' } : {}),
  }, { estado: fila.estado, intentos: String(fila.intentos) })
}

/**
 * La corrida creó el evento pero no pudo anotarlo. Si fue porque una cancelación tomó la fila
 * (`borrar`/`borrado`), ese evento se borra YA: la cancelación pudo darlo por borrado con un 404
 * antes de que existiera. Si se borra, `borrado`; si no, `borrar` con su id y los intentos en cero
 * (así la escritura condicionada de la cancelación, que tomó la fila con otros intentos, ya no la
 * da por borrada). Si la fila sigue pendiente (falló la base), no se toca: el reintento la anota con
 * el mismo id (409).
 */
async function deshacerSiSeCancelo(
  ctx: Contexto, fila: FilaEvento, propietario: string, calendarId: string, eventId: string,
): Promise<void> {
  const actual = (await leerFilas(ctx, fila.solicitud_id)).find(f => f.id === fila.id)
  if (!actual || (actual.estado !== 'borrar' && actual.estado !== 'borrado')) return
  const r = await borrarEvento({ tenant: ctx.tenant, propietario, calendarId, eventId })
  const cambios = r.ok
    ? { estado: 'borrado', google_event_id: eventId, ultimo_error: null }
    : { estado: 'borrar', google_event_id: eventId, intentos: 0, ultimo_error: r.error.slice(0, MAX_ERROR) }
  for (const estado of ['borrar', 'borrado']) {
    if (await escribirSiSigue(ctx, fila, cambios, { estado })) return
  }
}

/**
 * El calendario personal solo existe si el correo es del dominio del tenant: Google no deja suplantar a
 * una cuenta de otro dominio, y la fila quedaría en `error` gastando sus intentos para nada.
 */
function correoDelDominio(ctx: Contexto): string | null {
  const dominio = ctx.tenant.dominio.trim().toLowerCase()
  const correo = ctx.persona.correo
  return correo && dominio && correo.endsWith(`@${dominio}`) ? correo : null
}

/**
 * Las filas que faltan, en `pendiente`. Un insert que falla —también el de la fila que una corrida
 * simultánea acaba de insertar (unique por solicitud y destino)— no corta: quien llama relee.
 */
async function asegurarFilas(ctx: Contexto, solicitudId: string, existentes: FilaEvento[], compartido: string | null) {
  const quiero: { destino: Destino; calendar_id: string }[] = []
  if (correoDelDominio(ctx)) quiero.push({ destino: 'personal', calendar_id: 'primary' })
  if (compartido) quiero.push({ destino: 'compartido', calendar_id: compartido })
  for (const q of quiero) {
    if (existentes.some(f => f.destino === q.destino)) continue
    await ctx.db.insertar(TABLA, { solicitud_id: solicitudId, ...q, estado: 'pendiente', intentos: 0 })
  }
}

/** Crea en Google lo que falta. Devuelve `true` si Google dijo que el scope no está autorizado. */
async function crearFaltantes(
  ctx: Contexto, solicitudId: string, eventos: Record<Destino, EventoCalendario>,
): Promise<boolean> {
  for (const fila of await leerFilas(ctx, solicitudId)) {
    if ((fila.estado !== 'pendiente' && fila.estado !== 'error') || fila.intentos >= MAX_INTENTOS) continue
    const propietario = propietarioDe(ctx, fila)
    if (!propietario || !fila.calendar_id) {
      await sinDestino(ctx, fila)
      continue
    }
    if (!(await tomar(ctx, fila))) continue

    const r = await crearEvento({
      tenant: ctx.tenant, propietario, calendarId: fila.calendar_id, evento: eventos[fila.destino],
      idCliente: idClienteDe(fila.id),
    })
    if (r.ok) {
      const anotada = await escribirSiSigue(ctx, fila, { estado: 'creado', google_event_id: r.id, ultimo_error: null }, tomada(fila))
      if (!anotada) await deshacerSiSeCancelo(ctx, fila, propietario, fila.calendar_id, r.id)
      continue
    }
    await escribirSiSigue(ctx, fila, { estado: 'error', ultimo_error: r.error.slice(0, MAX_ERROR) }, tomada(fila))
    if (r.sinPermiso) return true
  }
  return false
}

/**
 * Pasa a `borrar` todo lo que pudo llegar a Google (también lo `pendiente` o en `error`: pudo crearse
 * sin anotarse) con los intentos en cero, y borra. Un evento que Google ya no tiene cuenta como borrado.
 * Devuelve `true` si Google dijo que el scope no está autorizado: como al crear, el resto de la empresa
 * no se intenta en esta corrida (no gasta intentos). El fallo queda en `ultimo_error` con el texto fijo.
 */
async function borrarTodos(ctx: Contexto, solicitudId: string): Promise<boolean> {
  for (const fila of await leerFilas(ctx, solicitudId)) {
    if (fila.estado === 'pendiente' || fila.estado === 'creado' || fila.estado === 'error') {
      await escribirSiSigue(ctx, fila, { estado: 'borrar', intentos: 0 }, { estado: fila.estado })
    }
  }
  for (const fila of await leerFilas(ctx, solicitudId)) {
    if (fila.estado !== 'borrar' || fila.intentos >= MAX_INTENTOS) continue
    const propietario = propietarioDe(ctx, fila)
    if (!propietario || !fila.calendar_id) {
      await sinDestino(ctx, fila)
      continue
    }
    if (!(await tomar(ctx, fila))) continue

    const r = await borrarEvento({
      tenant: ctx.tenant, propietario, calendarId: fila.calendar_id,
      eventId: fila.google_event_id ?? idClienteDe(fila.id),
    })
    await escribirSiSigue(
      ctx, fila,
      r.ok ? { estado: 'borrado', ultimo_error: null } : { ultimo_error: r.error.slice(0, MAX_ERROR) },
      tomada(fila),
    )
    if (!r.ok && r.error === SIN_PERMISO) return true
  }
  return false
}

/**
 * Cómo terminó la reconciliación de una solicitud:
 *  - `atendida`: se miró contra Google (o no había nada que hacer en su estado);
 *  - `en_espera`: sin tenant o con Google apagado en su empresa en esta corrida; puede cambiar;
 *  - `imposible`: la solicitud no existe, no es guiada, no tiene persona o sus datos no arman evento.
 */
type Resultado = 'atendida' | 'en_espera' | 'imposible'

/**
 * Reconcilia una solicitud. `apagadas` junta las empresas que Google rechazó por permiso.
 * LANZA `FalloDeEtapa`: quien la llama la atrapa.
 */
async function sincronizarCon(solicitudId: string, apagadas: Set<string>): Promise<Resultado> {
  const grupo = await ambitoDelGrupo()
  const s = await leerSolicitud(grupo, solicitudId)
  if (!s) return 'imposible'
  const persona = await leerPersona(s.employee_id)
  if (!persona) return 'imposible'
  if (apagadas.has(persona.empresaId)) return 'en_espera'
  const tenant = await tenantDeEmpresa(persona.empresaId)
  if (!tenant) return 'en_espera'
  const ctx: Contexto = { db: clienteConAmbito(ambitoUna(persona.empresaId)), tenant, persona }

  const eventos = eventosDe({
    tipo: s.tipo, estado: s.estado, colaborador: persona.nombre, desde: s.desde, hasta: s.hasta,
    horaDesde: s.hora_desde, horaHasta: s.hora_hasta, motivo: s.motivo, destino: s.destino,
  })
  if (eventos) {
    await asegurarFilas(ctx, s.id, await leerFilas(ctx, s.id), await calendarioCompartido(ctx))
    if (await crearFaltantes(ctx, s.id, eventos)) apagadas.add(persona.empresaId)
    // Una cancelación o un rechazo pudo llegar mientras se creaban: lo que se creó se borra ya.
    const despues = await leerSolicitud(grupo, s.id)
    if (despues && TERMINALES.includes(despues.estado) && (await borrarTodos(ctx, s.id))) {
      apagadas.add(persona.empresaId)
    }
  } else if (TERMINALES.includes(s.estado)) {
    if (await borrarTodos(ctx, s.id)) apagadas.add(persona.empresaId)
  } else if (s.estado === 'aprobada' || s.estado === 'registrada') {
    // Lista pero sin datos para armar el evento (horas o destino): nada que mandar.
    return 'imposible'
  }
  return 'atendida'
}

/** Lleva a Google el estado actual de la solicitud. Nunca lanza. */
export async function sincronizarEventos(solicitudId: string): Promise<void> {
  try {
    if (!UUID.test(solicitudId)) return
    await sincronizarCon(solicitudId, new Set())
  } catch (e) {
    registrar(e)
  }
}

/**
 * El reintento: toma hasta `limite` filas `pendiente`/`borrar`/`error` con intentos por debajo del
 * tope, las que hace más tiempo que no se tocan primero (orden estable por `actualizado_el` e `id`), y
 * reconcilia cada solicitud una vez. Después, cada fila del lote que siga como se leyó (mismo estado e
 * intentos: la corrida no la tocó) pasa al final de la cola sin gastar intentos —sin tenant, Google
 * apagado en su empresa, un fallo—, así no ocupa cada día los mismos lugares del lote. Si la solicitud
 * ya no se puede llevar a Google (no existe, no es guiada, sin persona), sus filas GASTAN un intento
 * con un error fijo: llegan al tope y salen de la cola. Devuelve cuántas solicitudes atendió. Nunca lanza.
 *
 * La lectura cruza empresas a propósito (no hay sesión ni ámbito en un cron): exenta en
 * `lib/empresas/tablas.ts`. Cada solicitud se atiende después con el ámbito de su empresa.
 */
export async function reintentarEventos(
  limite: number,
): Promise<{ procesados: number; errorDeCorrida?: string }> {
  let procesados = 0
  try {
    if (!Number.isInteger(limite) || limite < 1) return { procesados }
    // Sin empresas activas la corrida entera no puede empezar: se devuelve marcado, no como un 0 mudo.
    const inicio = await iniciarCorrida()
    if ('errorDeCorrida' in inicio) return { procesados, errorDeCorrida: inicio.errorDeCorrida }
    const { data, error } = await getSupabase()
      .from('rrhh_eventos_calendario')
      .select('id,solicitud_id,empresa_id,estado,intentos')
      .in('estado', ['pendiente', 'borrar', 'error'])
      .lt('intentos', MAX_INTENTOS)
      .order('actualizado_el', { ascending: true })
      .order('id', { ascending: true })
      .limit(Math.min(limite, MAX_LOTE))
    if (error) throw new FalloDeEtapa('leer la cola')
    const filas = (data ?? []) as {
      id: string; solicitud_id: string; empresa_id: string; estado: EstadoFila; intentos: number
    }[]

    const apagadas = new Set<string>()
    for (const solicitudId of new Set(filas.map(f => f.solicitud_id))) {
      let resultado: Resultado = 'en_espera'
      try {
        resultado = await sincronizarCon(solicitudId, apagadas)
      } catch (e) {
        registrar(e)
      }
      if (resultado === 'atendida') procesados++
      for (const f of filas.filter(x => x.solicitud_id === solicitudId)) {
        const cambios = resultado === 'imposible'
          ? { intentos: f.intentos + 1, ultimo_error: SIN_SOLICITUD, actualizado_el: ahora() }
          : { actualizado_el: ahora() }
        await clienteConAmbito(ambitoUna(f.empresa_id))
          .escribir(TABLA, f.id, cambios, SUJETO, { estado: f.estado, intentos: String(f.intentos) })
      }
    }
  } catch (e) {
    registrar(e)
  }
  return { procesados }
}

/** Días hacia atrás (por `updated_at`) que mira el barrido de solicitudes sin filas en la cola. */
export const VENTANA_BARRIDO_DIAS = 14

/**
 * El barrido: las solicitudes guiadas `aprobada`/`registrada` tocadas en los últimos
 * `VENTANA_BARRIDO_DIAS` días que NO tienen ninguna fila en la cola —la base falló antes de
 * insertarlas, así que `reintentarEventos` nunca las ve— se reconcilian con `sincronizarEventos`.
 * Hasta `limite` solicitudes (y nunca más de `MAX_LOTE`), las más recientes primero. Devuelve a cuántas
 * llamó. Nunca lanza.
 *
 * Las solicitudes se leen con el ámbito del grupo (las empresas activas), por la misma puerta que el
 * resto. Una lectura cruza empresas a propósito (no hay sesión en un cron): la cola de esas
 * solicitudes (`solicitud_id`), exenta en `lib/empresas/tablas.ts`: solo ids, a lo sumo dos filas
 * por solicitud (≤ 200, por debajo del `max_rows` de 1000). La empresa de cada evento la decide
 * `sincronizarEventos` a partir del EMPLEADO de la solicitud.
 */
export async function barrerSolicitudesSinEventos(
  limite: number,
): Promise<{ barridas: number; errorDeCorrida?: string }> {
  let barridas = 0
  try {
    if (!Number.isInteger(limite) || limite < 1) return { barridas }
    const inicio = await iniciarCorrida()
    if ('errorDeCorrida' in inicio) return { barridas, errorDeCorrida: inicio.errorDeCorrida }
    const desde = new Date(Date.now() - VENTANA_BARRIDO_DIAS * 86_400_000).toISOString()
    const { data, error } = await clienteConAmbito(inicio.grupo)
      .tabla('rrhh_solicitudes', 'id')
      .eq('flujo', 2)
      .in('estado', ['aprobada', 'registrada'])
      .gte('updated_at', desde)
      .order('updated_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(Math.min(limite, MAX_LOTE))
    if (error) throw new FalloDeEtapa('leer las solicitudes recientes')
    const ids = ((data ?? []) as { id: string }[]).map(s => s.id)
    if (ids.length === 0) return { barridas }

    const { data: enCola, error: errorCola } = await getSupabase()
      .from('rrhh_eventos_calendario')
      .select('solicitud_id')
      .in('solicitud_id', ids)
    if (errorCola) throw new FalloDeEtapa('leer la cola de las recientes')
    const conFilas = new Set(((enCola ?? []) as { solicitud_id: string }[]).map(f => f.solicitud_id))

    for (const id of ids) {
      if (conFilas.has(id)) continue
      await sincronizarEventos(id)
      barridas++
    }
  } catch (e) {
    registrar(e)
  }
  return { barridas }
}
