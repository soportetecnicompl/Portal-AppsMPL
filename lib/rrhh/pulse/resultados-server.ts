import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { fechaEnHonduras } from '@/lib/fechas'
import { aplicarAlcance, type Alcance } from '@/lib/rrhh/alcance'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { puedeAdministrarPulse, puedeVerResultadosPulse, type RrhhRole } from '@/lib/rrhh/permissions'
import { mezclarSiTerminada } from './admin-server'
import {
  SIN_DEPARTAMENTO, armarEquipo, armarResultados, claveSede,
  type ResultadoEquipo, type ResultadosPulse,
} from './agregados'
import { estaEnDestino, rondaTerminada, type PersonaParaDestino } from './destino'
import {
  COLUMNAS_RESPUESTA, COLUMNAS_RONDA, COLUMNAS_RONDA_PREGUNTA,
  type PreguntaDeRonda, type RespuestaPulse, type RondaPulse, type RondaVisible,
} from './tipos'

/**
 * Lo que RRHH y las jefaturas ven del Pulse (spec §4 y §5).
 *
 * Es el ÚNICO módulo que lee `rrhh_pulse_respuestas`, y lo que devuelve ya pasó por el umbral y la
 * supresión complementaria (agregados.ts): al navegador nunca llega una respuesta cruda, ni un id de
 * persona, ni un `jefe_id`.
 *
 * ── Una sola vista por persona (spec §4.3) ──
 *  - RRHH (`puedeAdministrarPulse`): la vista de EMPRESA —el total y UN solo nivel, el `corte` de la
 *    ronda—, NUNCA la de equipo, aunque su alcance sea de equipo: un corte de equipo al lado de uno
 *    de departamento o de sede se restan y aíslan grupos menores al umbral.
 *  - Jefatura (y solo con alcance `equipo`): la vista de EQUIPO, las respuestas cuya jefatura
 *    directa está en su cadena de mando, filtradas en la consulta Y en memoria.
 *  - Colaborador, auditor, o una jefatura con otro alcance: null, sin consultar nada.
 *
 * ── Cuándo hay cifras (spec §4.3b) ──
 * Solo cuando la ronda TERMINÓ y sus respuestas se MEZCLARON. Abierta: RRHH ve cuántos respondieron
 * y la jefatura nada (comparar un día con el siguiente diría qué respondió quien llegó último).
 * Terminada sin mezclar: se mezcla acá y se vuelve a leer la ronda; si sigue sin mezclar, falla
 * cerrado (`preparando: true`, ninguna cifra) y la pantalla pide volver a intentar.
 *
 * ── Doble cerrojo ──
 * La ronda, las respuestas y el padrón se leen con `clienteConAmbito`, y cada fila se vuelve a
 * comprobar en memoria (ronda y empresa). Preguntas y participación no tienen `empresa_id`: se piden
 * por el id de una ronda ya leída con ámbito y se filtran otra vez por ese id.
 *
 * ── Contactos ──
 * La bandeja vive acá porque es lo otro que solo ve RRHH. Las dos lecturas no se cruzan nunca: los
 * resultados no leen contactos y los contactos no leen respuestas ni participación.
 *
 * ── Consola ──
 * Solo mensajes de la base; nunca ids, correos, respuestas ni mensajes de contacto.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Consulta = ReturnType<ClienteConAmbito['tabla']>
type PersonaElegible = PersonaParaDestino & { id: string; jefe_id: string | null }
type FilaRespuesta = RespuestaPulse & { ronda_id: string; empresa_id: string }

export interface ContextoResultados {
  ambito: Ambito
  alcance: Alcance
  role: RrhhRole
  hoy: string
}

/**
 * `preparando`: la ronda terminó pero sus respuestas todavía no se pudieron mezclar; no hay cifras
 * y la pantalla dice "Las respuestas se están preparando; vuelve a intentarlo".
 */
export type VistaResultados =
  | {
      tipo: 'empresa'
      ronda: RondaVisible
      terminada: boolean
      preparando: boolean
      participaciones: number
      resultados: ResultadosPulse | null
    }
  | { tipo: 'equipo'; ronda: RondaVisible; terminada: boolean; preparando: boolean; resultado: ResultadoEquipo | null }

type Vista = 'empresa' | 'equipo'

/** Qué vista le toca a quien pide, o null. Una persona, una vista: nunca las dos. */
function vistaDe(role: RrhhRole, alcance: Alcance): Vista | null {
  if (!puedeVerResultadosPulse(role)) return null
  if (puedeAdministrarPulse(role)) return 'empresa'
  return role === 'jefatura' && alcance.tipo === 'equipo' ? 'equipo' : null
}

export async function getResultadosRonda(
  ctx: ContextoResultados, rondaId: string,
): Promise<VistaResultados | null> {
  const vista = vistaDe(ctx.role, ctx.alcance)
  if (vista === null) return null
  if (typeof rondaId !== 'string' || !UUID.test(rondaId)) return null

  const db = clienteConAmbito(ctx.ambito)
  let ronda = await leerRonda(db, ctx.ambito, rondaId)
  if (!ronda || ronda.estado === 'borrador') return null

  const visible: RondaVisible = {
    id: ronda.id, nombre: ronda.nombre, estado: ronda.estado, abre: ronda.abre, cierra: ronda.cierra,
  }
  const terminada = rondaTerminada(ronda, ctx.hoy)

  if (!terminada) {
    if (vista === 'equipo') return { tipo: 'equipo', ronda: visible, terminada, preparando: false, resultado: null }
    const participaciones = await contarParticipaciones(ronda.id)
    return { tipo: 'empresa', ronda: visible, terminada, preparando: false, participaciones, resultados: null }
  }

  // Terminada: sin mezcla no hay cifras. Se mezcla y se vuelve a leer; si sigue sin mezclar, nada.
  if (ronda.mezclada_el === null) {
    const mezcla = await mezclarSiTerminada(ctx.ambito, ronda.id, ctx.hoy)
    ronda = mezcla.ok ? await leerRonda(db, ctx.ambito, rondaId) : ronda
    if (!ronda) return null
  }
  const mezclada = ronda.mezclada_el !== null

  if (vista === 'equipo') {
    if (!mezclada || ctx.alcance.tipo !== 'equipo') {
      return { tipo: 'equipo', ronda: visible, terminada, preparando: !mezclada, resultado: null }
    }
    return { tipo: 'equipo', ronda: visible, terminada, preparando: false, resultado: await resultadoEquipo(db, ctx, ronda) }
  }

  const participaciones = await contarParticipaciones(ronda.id)
  if (!mezclada) {
    return { tipo: 'empresa', ronda: visible, terminada, preparando: true, participaciones, resultados: null }
  }
  return {
    tipo: 'empresa', ronda: visible, terminada, preparando: false, participaciones,
    resultados: await resultadosEmpresa(db, ctx, ronda),
  }
}

async function resultadosEmpresa(
  db: ClienteConAmbito, ctx: ContextoResultados, ronda: RondaPulse,
): Promise<ResultadosPulse> {
  const porDepartamento = ronda.corte === 'departamento'
  const [preguntas, respuestas, personas, departamentos] = await Promise.all([
    leerPreguntas(ronda.id),
    leerRespuestas(db, ctx.ambito, ronda),
    leerPersonas(db, ctx.ambito),
    // Los nombres solo hacen falta si el corte es por departamento.
    porDepartamento ? getDepartamentos(ctx.ambito, { incluirInactivos: true }) : Promise.resolve([]),
  ])
  const enDestino = personas.filter(p => estaEnDestino(p, ronda))
  // Solo el padrón del nivel publicado: el del otro nivel no entra ni al cálculo.
  const vacio = new Map<string, number>()
  return armarResultados({
    preguntas,
    respuestas,
    corte: ronda.corte,
    nombresDepartamento: new Map(departamentos.map(d => [d.id, d.nombre])),
    elegibles: {
      total: enDestino.length,
      porDepartamento: porDepartamento ? contarPor(enDestino, p => p.departamento_id || SIN_DEPARTAMENTO) : vacio,
      porSede: porDepartamento ? vacio : contarPor(enDestino, p => claveSede(p.sede)),
    },
  })
}

async function resultadoEquipo(
  db: ClienteConAmbito, ctx: ContextoResultados, ronda: RondaPulse,
): Promise<ResultadoEquipo> {
  const alcance = ctx.alcance
  if (alcance.tipo !== 'equipo') throw new Error('La vista de equipo necesita un alcance de equipo')
  const ids = alcance.employeeIds
  const equipo = new Set(ids)
  const [preguntas, respuestas, personas] = await Promise.all([
    leerPreguntas(ronda.id),
    leerRespuestas(db, ctx.ambito, ronda, q => q.in('jefe_id', ids)),
    leerPersonas(db, ctx.ambito, q => aplicarAlcance(q, alcance, 'id')),
  ])
  // Segundo cerrojo: aunque la consulta trajera de más, solo cuenta lo de su cadena de mando.
  const delEquipo = respuestas.filter(r => r.jefe_id !== null && equipo.has(r.jefe_id))
  const elegibles = personas.filter(
    p => equipo.has(p.id) && p.jefe_id !== null && equipo.has(p.jefe_id) && estaEnDestino(p, ronda),
  ).length
  return armarEquipo({ preguntas, respuestas: delEquipo, elegibles })
}

/** La ronda, si existe DENTRO del ámbito (una de otra empresa es null, igual que una inexistente). */
async function leerRonda(db: ClienteConAmbito, ambito: Ambito, id: string): Promise<RondaPulse | null> {
  const { data, error } = await db.tabla('rrhh_pulse_rondas', COLUMNAS_RONDA).eq('id', id).maybeSingle()
  if (error) throw new Error(`No se pudo leer la ronda: ${error.message}`)
  const ronda = data as RondaPulse | null
  if (!ronda || ronda.id !== id || !alcanzaAEmpresa(ambito, ronda.empresa_id)) return null
  return ronda
}

async function leerPreguntas(rondaId: string): Promise<PreguntaDeRonda[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_pulse_ronda_preguntas')
    .select(COLUMNAS_RONDA_PREGUNTA)
    .eq('ronda_id', rondaId)
    .order('orden')
  if (error) throw new Error(`No se pudieron leer las preguntas de la ronda: ${error.message}`)
  return ((data ?? []) as unknown as PreguntaDeRonda[])
    .filter(p => p.ronda_id === rondaId)
    .map(p => ({ ronda_id: p.ronda_id, orden: p.orden, texto: p.texto, tipo: p.tipo }))
    .sort((a, b) => a.orden - b.orden)
}

/** Si PostgREST cortó la lista (max_rows), las cifras saldrían mal: mejor no dar ninguna. */
function exigirCompleta(filas: readonly unknown[], count: number | null | undefined, que: string) {
  if (typeof count === 'number' && filas.length < count) {
    throw new Error(`La lectura de ${que} llegó incompleta (${filas.length} de ${count})`)
  }
}

/**
 * Las respuestas de la ronda: sin id, sin hora y sin persona. Se piden además la ronda y la empresa
 * SOLO para comprobarlas en memoria; se descartan antes de agregar.
 */
async function leerRespuestas(
  db: ClienteConAmbito, ambito: Ambito, ronda: RondaPulse, filtrar: (q: Consulta) => Consulta = q => q,
): Promise<RespuestaPulse[]> {
  const { data, error, count } = await filtrar(
    db.tabla('rrhh_pulse_respuestas', `${COLUMNAS_RESPUESTA},ronda_id,empresa_id`, { count: 'exact' })
      .eq('ronda_id', ronda.id),
  )
  if (error) throw new Error(`No se pudieron leer las respuestas: ${error.message}`)
  const filas = (data ?? []) as FilaRespuesta[]
  exigirCompleta(filas, count, 'las respuestas')
  return filas
    .filter(r => r.ronda_id === ronda.id && r.empresa_id === ronda.empresa_id && alcanzaAEmpresa(ambito, r.empresa_id))
    .map(r => ({
      orden_pregunta: r.orden_pregunta, tipo: r.tipo, valor: r.valor, texto: r.texto,
      departamento_id: r.departamento_id, sede: r.sede, jefe_id: r.jefe_id,
    }))
}

/** El padrón activo de hoy, para la tasa de respuesta. Nunca sale de este módulo. */
async function leerPersonas(
  db: ClienteConAmbito, ambito: Ambito, filtrar: (q: Consulta) => Consulta = q => q,
): Promise<PersonaElegible[]> {
  const { data, error, count } = await filtrar(
    db.tabla('employees', 'id,empresa_id,departamento_id,sede,status,jefe_id', { count: 'exact' }).eq('status', 'active'),
  )
  if (error) throw new Error(`No se pudo leer el padrón para la tasa de respuesta: ${error.message}`)
  const filas = (data ?? []) as PersonaElegible[]
  exigirCompleta(filas, count, 'el padrón')
  return filas.filter(p => p.empresa_id !== null && alcanzaAEmpresa(ambito, p.empresa_id))
}

/** Cuántas personas respondieron. De la participación solo se pide la ronda: se cuenta, no se nombra. */
async function contarParticipaciones(rondaId: string): Promise<number> {
  const { data, error, count } = await getSupabase()
    .from('rrhh_pulse_participacion')
    .select('ronda_id', { count: 'exact' })
    .eq('ronda_id', rondaId)
  if (error) throw new Error(`No se pudo contar la participación: ${error.message}`)
  const filas = (data ?? []) as { ronda_id: string }[]
  exigirCompleta(filas, count, 'la participación')
  return filas.filter(p => p.ronda_id === rondaId).length
}

function contarPor<T>(xs: readonly T[], clave: (x: T) => string): Map<string, number> {
  const m = new Map<string, number>()
  for (const x of xs) m.set(clave(x), (m.get(clave(x)) ?? 0) + 1)
  return m
}

// ── La bandeja de contactos ───────────────────────────────────────────────────────

export interface ContactoPulse {
  id: string
  ronda: string
  persona: string
  mensaje: string
  estado: 'nuevo' | 'atendido'
  creado: string
  atendidoPor: string
}

interface FilaContacto {
  id: string
  ronda_id: string
  employee_id: string
  mensaje: string
  estado: 'nuevo' | 'atendido'
  created_at: string
  atendido_por: string
}

/** Las solicitudes de contacto de las rondas de la empresa. Solo RRHH; no toca respuestas ni participación. */
export async function getContactos(ctx: { ambito: Ambito; role: RrhhRole }): Promise<ContactoPulse[]> {
  if (!puedeAdministrarPulse(ctx.role)) return []
  const db = clienteConAmbito(ctx.ambito)

  const { data: rondas, error } = await db.tabla('rrhh_pulse_rondas', 'id,nombre,empresa_id')
  if (error) throw new Error(`No se pudieron leer las rondas: ${error.message}`)
  const nombreRonda = new Map(
    ((rondas ?? []) as { id: string; nombre: string; empresa_id: string }[])
      .filter(r => alcanzaAEmpresa(ctx.ambito, r.empresa_id))
      .map(r => [r.id, r.nombre]),
  )
  if (nombreRonda.size === 0) return []

  const contactos = await getSupabase()
    .from('rrhh_pulse_contactos')
    .select('id,ronda_id,employee_id,mensaje,estado,created_at,atendido_por')
    .in('ronda_id', [...nombreRonda.keys()])
    .order('created_at', { ascending: false })
  if (contactos.error) throw new Error(`No se pudieron leer las solicitudes de contacto: ${contactos.error.message}`)
  // Segundo cerrojo: solo las de rondas leídas con ámbito.
  const filas = ((contactos.data ?? []) as unknown as FilaContacto[]).filter(f => nombreRonda.has(f.ronda_id))
  if (filas.length === 0) return []

  const { data: personas, error: errorPersonas } = await db
    .tabla('employees', 'id,first_name,last_name')
    .in('id', [...new Set(filas.map(f => f.employee_id))])
  if (errorPersonas) throw new Error(`No se pudieron leer los nombres: ${errorPersonas.message}`)
  const nombre = new Map(
    ((personas ?? []) as { id: string; first_name: string; last_name: string }[])
      .map(p => [p.id, `${p.first_name} ${p.last_name}`.trim()]),
  )

  return filas.map(f => ({
    id: f.id,
    ronda: nombreRonda.get(f.ronda_id) ?? '',
    persona: nombre.get(f.employee_id) ?? '(fuera de esta empresa)',
    mensaje: f.mensaje,
    estado: f.estado,
    creado: fechaEnHonduras(new Date(f.created_at)),
    atendidoPor: f.atendido_por,
  }))
}

const ERROR_CONTACTO = 'No se pudo marcar la solicitud. Inténtalo de nuevo en un momento.'

/**
 * Marca una solicitud como atendida, si es de una ronda de la empresa (doble cerrojo: la ronda se
 * lee con ámbito y se comprueba en memoria). El estado va en el WHERE. Mensaje de error o null.
 */
export async function marcarContactoAtendido(ambito: Ambito, id: string, email: string): Promise<string | null> {
  const sb = getSupabase()
  const { data, error } = await sb.from('rrhh_pulse_contactos').select('id,ronda_id,estado').eq('id', id).maybeSingle()
  if (error) {
    console.error('Pulse: no se pudo leer una solicitud de contacto:', error.message)
    return ERROR_CONTACTO
  }
  const contacto = data as { id: string; ronda_id: string; estado: string } | null
  if (!contacto || contacto.id !== id) return 'Esa solicitud no existe'

  const { data: ronda, error: errorRonda } = await clienteConAmbito(ambito)
    .tabla('rrhh_pulse_rondas', 'id,empresa_id')
    .eq('id', contacto.ronda_id)
    .maybeSingle()
  if (errorRonda) {
    console.error('Pulse: no se pudo leer la ronda de una solicitud:', errorRonda.message)
    return ERROR_CONTACTO
  }
  const deLaEmpresa = ronda as { id: string; empresa_id: string } | null
  if (!deLaEmpresa || deLaEmpresa.id !== contacto.ronda_id || !alcanzaAEmpresa(ambito, deLaEmpresa.empresa_id)) {
    return 'Esa solicitud no es de tu empresa'
  }
  if (contacto.estado === 'atendido') return null

  const { data: hecho, error: errorUpdate } = await sb
    .from('rrhh_pulse_contactos')
    .update({ estado: 'atendido', atendido_por: email })
    .eq('id', id)
    .eq('ronda_id', contacto.ronda_id)
    .eq('estado', 'nuevo')
    .select('id')
  if (errorUpdate) {
    console.error('Pulse: no se pudo marcar una solicitud como atendida:', errorUpdate.message)
    return ERROR_CONTACTO
  }
  return (hecho ?? []).length > 0 ? null : 'La solicitud cambió mientras tanto: recarga la página'
}
