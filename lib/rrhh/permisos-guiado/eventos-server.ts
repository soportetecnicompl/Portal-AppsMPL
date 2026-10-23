import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { ambitoUna } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { borrarEvento, crearEvento, type EventoCalendario } from '@/lib/google/calendario'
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
 *  - Una fila que deja de estar `pendiente` mientras Google la creaba (una cancelación llegó en el
 *    medio) vuelve a `borrar`, y al final se relee la solicitud: si ya no está aprobada, se borra ya.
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

const TABLA = 'rrhh_eventos_calendario' as const
const SUJETO = 'El evento de calendario'
const MAX_ERROR = 500
const TERMINALES: readonly EstadoSolicitud[] = ['cancelada', 'rechazada']
const COLUMNAS_FILA = 'id,solicitud_id,destino,google_event_id,calendar_id,estado,intentos'
const COLUMNAS_SOLICITUD = 'id,employee_id,tipo,estado,flujo,desde,hasta,hora_desde,hora_hasta,motivo,destino'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MENSAJE = '[permisos-guiados] Google Calendar: la sincronización se cortó en la etapa'

type Etapa =
  | 'leer la solicitud' | 'leer la persona' | 'leer el calendario compartido' | 'leer los eventos'
  | 'leer la cola' | 'inesperada'

class FalloDeEtapa extends Error {
  constructor(readonly etapa: Etapa) {
    super(etapa)
    this.name = 'FalloDeEtapa'
  }
}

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

/** La solicitud guiada (`flujo = 2`), o `null`. Las de la vía de siempre no van a Google. */
async function leerSolicitud(id: string): Promise<Solicitud | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_solicitudes').select(COLUMNAS_SOLICITUD).eq('id', id).maybeSingle()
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
 * Las filas que faltan, en `pendiente`. Un insert que falla —también el de la fila que una corrida
 * simultánea acaba de insertar (unique por solicitud y destino)— no corta: quien llama relee.
 */
async function asegurarFilas(ctx: Contexto, solicitudId: string, existentes: FilaEvento[], compartido: string | null) {
  const quiero: { destino: Destino; calendar_id: string }[] = []
  if (ctx.persona.correo) quiero.push({ destino: 'personal', calendar_id: 'primary' })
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
    if (!propietario || !fila.calendar_id || !(await tomar(ctx, fila))) continue

    const r = await crearEvento({
      tenant: ctx.tenant, propietario, calendarId: fila.calendar_id, evento: eventos[fila.destino],
      idCliente: idClienteDe(fila.id),
    })
    if (r.ok) {
      const anotada = await escribirSiSigue(ctx, fila, { estado: 'creado', google_event_id: r.id, ultimo_error: null }, tomada(fila))
      // La fila dejó de estar pendiente mientras Google la creaba: una cancelación la dio por borrada
      // antes de que existiera. Vuelve a `borrar`, con el id que Google acaba de dar.
      if (!anotada) {
        await escribirSiSigue(ctx, fila, { estado: 'borrar', google_event_id: r.id, intentos: 0 }, { estado: 'borrado' })
      }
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
 */
async function borrarTodos(ctx: Contexto, solicitudId: string): Promise<void> {
  for (const fila of await leerFilas(ctx, solicitudId)) {
    if (fila.estado === 'pendiente' || fila.estado === 'creado' || fila.estado === 'error') {
      await escribirSiSigue(ctx, fila, { estado: 'borrar', intentos: 0 }, { estado: fila.estado })
    }
  }
  for (const fila of await leerFilas(ctx, solicitudId)) {
    if (fila.estado !== 'borrar' || fila.intentos >= MAX_INTENTOS) continue
    const propietario = propietarioDe(ctx, fila)
    if (!propietario || !fila.calendar_id || !(await tomar(ctx, fila))) continue

    const r = await borrarEvento({
      tenant: ctx.tenant, propietario, calendarId: fila.calendar_id,
      eventId: fila.google_event_id ?? idClienteDe(fila.id),
    })
    await escribirSiSigue(
      ctx, fila,
      r.ok ? { estado: 'borrado', ultimo_error: null } : { ultimo_error: r.error.slice(0, MAX_ERROR) },
      tomada(fila),
    )
  }
}

/**
 * Reconcilia una solicitud. Devuelve `false` si no hizo nada (no existe, no es guiada, sin tenant o con
 * Google apagado en esta corrida); `apagadas` junta las empresas que Google rechazó por permiso.
 * LANZA `FalloDeEtapa`: quien la llama la atrapa.
 */
async function sincronizarCon(solicitudId: string, apagadas: Set<string>): Promise<boolean> {
  const s = await leerSolicitud(solicitudId)
  if (!s) return false
  const persona = await leerPersona(s.employee_id)
  if (!persona || apagadas.has(persona.empresaId)) return false
  const tenant = await tenantDeEmpresa(persona.empresaId)
  if (!tenant) return false
  const ctx: Contexto = { db: clienteConAmbito(ambitoUna(persona.empresaId)), tenant, persona }

  const eventos = eventosDe({
    tipo: s.tipo, estado: s.estado, colaborador: persona.nombre, desde: s.desde, hasta: s.hasta,
    horaDesde: s.hora_desde, horaHasta: s.hora_hasta, motivo: s.motivo, destino: s.destino,
  })
  if (eventos) {
    await asegurarFilas(ctx, s.id, await leerFilas(ctx, s.id), await calendarioCompartido(ctx))
    if (await crearFaltantes(ctx, s.id, eventos)) apagadas.add(persona.empresaId)
    // Una cancelación o un rechazo pudo llegar mientras se creaban: lo que se creó se borra ya.
    const despues = await leerSolicitud(s.id)
    if (despues && TERMINALES.includes(despues.estado)) await borrarTodos(ctx, s.id)
  } else if (TERMINALES.includes(s.estado)) {
    await borrarTodos(ctx, s.id)
  }
  return true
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
 * reconcilia cada solicitud una vez. Las filas de una solicitud que no se pudo atender (sin tenant,
 * Google apagado en su empresa, un fallo) pasan al final de la cola sin gastar intentos: así no ocupan
 * cada día los mismos lugares del lote. Devuelve cuántas solicitudes atendió. Nunca lanza.
 *
 * La lectura cruza empresas a propósito (no hay sesión ni ámbito en un cron): exenta en
 * `lib/empresas/tablas.ts`. Cada solicitud se atiende después con el ámbito de su empresa.
 */
export async function reintentarEventos(limite: number): Promise<{ procesados: number }> {
  let procesados = 0
  try {
    if (!Number.isInteger(limite) || limite < 1) return { procesados }
    const { data, error } = await getSupabase()
      .from('rrhh_eventos_calendario')
      .select('id,solicitud_id,empresa_id,estado')
      .in('estado', ['pendiente', 'borrar', 'error'])
      .lt('intentos', MAX_INTENTOS)
      .order('actualizado_el', { ascending: true })
      .order('id', { ascending: true })
      .limit(Math.min(limite, MAX_LOTE))
    if (error) throw new FalloDeEtapa('leer la cola')
    const filas = (data ?? []) as { id: string; solicitud_id: string; empresa_id: string; estado: EstadoFila }[]

    const apagadas = new Set<string>()
    for (const solicitudId of new Set(filas.map(f => f.solicitud_id))) {
      let atendida = false
      try {
        atendida = await sincronizarCon(solicitudId, apagadas)
      } catch (e) {
        registrar(e)
      }
      if (atendida) {
        procesados++
        continue
      }
      for (const f of filas.filter(x => x.solicitud_id === solicitudId)) {
        await clienteConAmbito(ambitoUna(f.empresa_id))
          .escribir(TABLA, f.id, { actualizado_el: ahora() }, SUJETO, { estado: f.estado })
      }
    }
  } catch (e) {
    registrar(e)
  }
  return { procesados }
}
