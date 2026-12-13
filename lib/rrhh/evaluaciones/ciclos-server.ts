import 'server-only'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { mensajeSinFilas } from '@/lib/empresas/escritura'
import { generarAsignaciones, tiposSinPreguntas, type Asignacion, type Persona, type TipoEvaluacion } from './dominio'
import type { SeccionDelBanco } from './banco-server'

/**
 * El IO de los ciclos de las evaluaciones 360: leerlos, crearlos, congelar el banco en ellos,
 * generarles las asignaciones y cambiarles el estado.
 *
 * No decide quién puede (eso lo hace ciclos-actions.ts antes de llamar) ni cuándo un ciclo puede
 * abrirse (también las acciones). Las seis tablas de evaluaciones llevan `empresa_id` y se leen y
 * escriben SOLO con `clienteConAmbito`; cada lectura vuelve a filtrar en memoria con
 * `alcanzaAEmpresa` (doble cerrojo, como el banco).
 *
 * ── Abrir un ciclo es reintentable, no atómico ──
 * Copiar las preguntas, insertar las asignaciones y marcar el ciclo `abierto` son tres escrituras
 * sin transacción entre ellas. La marca de `abierto` va SIEMPRE al final, así que una falla a medias
 * deja un `borrador`. Al reintentar, abrir primero borra las copias y asignaciones que dejó el
 * intento anterior en ese borrador (R5, `limpiarCicloEnBorrador`) y luego vuelve a insertarlo todo.
 *
 * ── Consola ──
 * Solo se registra el mensaje de la base, nunca ids ni nombres de personas.
 */

export interface CicloResumen {
  id: string
  empresaId: string
  nombre: string
  inicio: string
  cierre: string
  estado: 'borrador' | 'abierto' | 'cerrado'
  abiertoEl: string | null
  cerradoEl: string | null
  asignaciones: { auto: number; lider: number; equipo: number; enviadas: number }
}

export interface FilaCiclo {
  id: string
  empresa_id: string
  nombre: string
  inicio: string
  cierre: string
  estado: 'borrador' | 'abierto' | 'cerrado'
  abierto_el: string | null
  cerrado_el: string | null
  created_at: string
}

export interface FilaAsignacion {
  ciclo_id: string
  empresa_id: string
  tipo: TipoEvaluacion
  estado: string
  evaluador_id: string
  evaluado_id: string
}

export interface FilaCicloPregunta {
  ciclo_id: string
  empresa_id: string
  aplica_auto: boolean
  aplica_lider: boolean
  aplica_equipo: boolean
}

const COLUMNAS_CICLO = 'id, empresa_id, nombre, inicio, cierre, estado, abierto_el, cerrado_el, created_at'
const COLUMNAS_ASIGNACION = 'ciclo_id, empresa_id, tipo, estado, evaluador_id, evaluado_id'
const COLUMNAS_PARTICIPANTE = 'id, jefe_id, email, estado_laboral, empresa_id'
/** El `max_rows` de PostgREST: una lectura sin paginar se corta aquí sin avisar. */
const PAGINA = 1000
/** Filas por upsert: un ciclo grande no manda cientos de filas en una sola petición. */
const LOTE = 500

export const ERROR_GENERICO_CICLOS = 'No se pudo guardar. Inténtalo de nuevo en un momento.'
export const MENSAJE_YA_ABIERTO = 'Ya hay un ciclo abierto en esta empresa: ciérralo antes de abrir otro'
export const MENSAJE_BANCO_CAMBIO = 'El banco de preguntas cambió mientras se abría el ciclo; vuelve a intentarlo.'
export const MENSAJE_CICLO_CAMBIO = 'El ciclo cambió de estado mientras tanto: recarga e inténtalo de nuevo'
export const SUJETO_CICLO = 'Ese ciclo'

const PARA_EL_TIPO: Record<TipoEvaluacion, string> = {
  auto: 'la autoevaluación',
  lider: 'evaluar al líder',
  equipo: 'evaluar al equipo',
}
/** El rechazo de abrir o sincronizar cuando a un tipo de asignación no le aplica ninguna pregunta. */
export const mensajeSinPreguntasPara = (tipos: readonly TipoEvaluacion[]) =>
  `No hay preguntas activas para ${PARA_EL_TIPO[tipos[0]!]}`

/** Un rechazo de `sincronizarCiclo` con el mensaje ya listo para mostrar. Los fallos de la base lanzan otros errores. */
export class ErrorSincronizacion extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorSincronizacion'
  }
}

// ── Lecturas ─────────────────────────────────────────────────────────────────────

type Pagina = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

/** Todas las filas de una consulta, por páginas, para no perder las que pasan de `max_rows`. */
async function leerTodo<T>(que: string, pagina: (desde: number, hasta: number) => Pagina): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await pagina(desde, desde + PAGINA - 1)
    if (error) throw new Error(`No se pudieron leer ${que}: ${error.message}`)
    const lote = (data ?? []) as T[]
    filas.push(...lote)
    if (lote.length < PAGINA) return filas
  }
}

/** Los ciclos del ámbito, el más reciente primero (por inicio y, a igualdad, por creación). */
export async function getFilasCiclos(ambito: Ambito): Promise<FilaCiclo[]> {
  const { data, error } = await clienteConAmbito(ambito).tabla('rrhh_eval_ciclos', COLUMNAS_CICLO)
  if (error) throw new Error(`No se pudieron leer los ciclos de evaluación: ${error.message}`)
  return ((data ?? []) as FilaCiclo[])
    .filter(c => alcanzaAEmpresa(ambito, c.empresa_id))
    .sort((a, b) =>
      a.inicio < b.inicio ? 1 : a.inicio > b.inicio ? -1
        : a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1
          : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

export async function getCiclos(ambito: Ambito): Promise<CicloResumen[]> {
  const ciclos = await getFilasCiclos(ambito)
  const ids = new Set(ciclos.map(c => c.id))
  const asignaciones = ids.size === 0 ? [] : await leerTodo<FilaAsignacion>('las asignaciones', (d, h) =>
    clienteConAmbito(ambito).tabla('rrhh_eval_asignaciones', COLUMNAS_ASIGNACION)
      .in('ciclo_id', [...ids]).order('id').range(d, h))

  const cuentas = new Map<string, CicloResumen['asignaciones']>()
  for (const x of asignaciones) {
    if (!ids.has(x.ciclo_id) || !alcanzaAEmpresa(ambito, x.empresa_id)) continue
    const c = cuentas.get(x.ciclo_id) ?? { auto: 0, lider: 0, equipo: 0, enviadas: 0 }
    if (x.tipo === 'auto' || x.tipo === 'lider' || x.tipo === 'equipo') c[x.tipo]++
    // Las del líder NO se cuentan: mientras el ciclo está abierto nadie (ni RRHH) ve nada de las
    // evaluaciones al líder, ni siquiera cuántas se enviaron.
    if (x.estado === 'enviada' && x.tipo !== 'lider') c.enviadas++
    cuentas.set(x.ciclo_id, c)
  }
  return ciclos.map(c => ({
    id: c.id,
    empresaId: c.empresa_id,
    nombre: c.nombre,
    inicio: c.inicio,
    cierre: c.cierre,
    estado: c.estado,
    abiertoEl: c.abierto_el,
    cerradoEl: c.cerrado_el,
    asignaciones: cuentas.get(c.id) ?? { auto: 0, lider: 0, equipo: 0, enviadas: 0 },
  }))
}

/**
 * Los participantes de una empresa: activos y con correo. Pide los dos filtros a la base y los
 * vuelve a aplicar en memoria (más la empresa), que es lo que descarta una fila ajena.
 */
export async function getParticipantes(ambito: Ambito, empresaId: string): Promise<Persona[]> {
  const filas = await leerTodo<{
    id: string; jefe_id: string | null; email: string | null; estado_laboral: string; empresa_id: string
  }>('los participantes', (d, h) =>
    clienteConAmbito(ambito).tabla('employees', COLUMNAS_PARTICIPANTE)
      .eq('empresa_id', empresaId).eq('estado_laboral', 'activo').neq('email', '')
      .order('id').range(d, h))
  return filas
    .filter(p =>
      p.empresa_id === empresaId && alcanzaAEmpresa(ambito, p.empresa_id) &&
      p.estado_laboral === 'activo' && typeof p.email === 'string' && p.email.trim() !== '')
    .map(p => ({ id: p.id, jefeId: p.jefe_id }))
}

/** Las asignaciones que un ciclo ya tiene (sin importar su estado). */
export async function getAsignacionesDelCiclo(ambito: Ambito, cicloId: string): Promise<FilaAsignacion[]> {
  const filas = await leerTodo<FilaAsignacion>('las asignaciones del ciclo', (d, h) =>
    clienteConAmbito(ambito).tabla('rrhh_eval_asignaciones', COLUMNAS_ASIGNACION)
      .eq('ciclo_id', cicloId).order('id').range(d, h))
  return filas.filter(x => x.ciclo_id === cicloId && alcanzaAEmpresa(ambito, x.empresa_id))
}

/** La foto de preguntas que el ciclo ya copió: solo a quién aplica cada una. */
export async function getPreguntasDelCiclo(ambito: Ambito, cicloId: string): Promise<FilaCicloPregunta[]> {
  const filas = await leerTodo<FilaCicloPregunta>('las preguntas del ciclo', (d, h) =>
    clienteConAmbito(ambito)
      .tabla('rrhh_eval_ciclo_preguntas', 'ciclo_id, empresa_id, aplica_auto, aplica_lider, aplica_equipo')
      .eq('ciclo_id', cicloId).order('id').range(d, h))
  return filas.filter(x => x.ciclo_id === cicloId && alcanzaAEmpresa(ambito, x.empresa_id))
}

// ── Cálculo ──────────────────────────────────────────────────────────────────────

export interface PreguntaCopiada {
  versionId: string
  seccionNombre: string
  seccionOrden: number
  orden: number
  aplicaAuto: boolean
  aplicaLider: boolean
  aplicaEquipo: boolean
}

/** Lo que el ciclo congela del banco: las preguntas activas de las secciones activas, en su versión vigente. */
export function preguntasParaCopiar(banco: readonly SeccionDelBanco[]): PreguntaCopiada[] {
  return banco.filter(s => s.activo).flatMap(s =>
    s.preguntas.filter(p => p.activo).map(p => ({
      versionId: p.versionId,
      seccionNombre: s.nombre,
      seccionOrden: s.orden,
      orden: p.orden,
      aplicaAuto: p.aplicaAuto,
      aplicaLider: p.aplicaLider,
      aplicaEquipo: p.aplicaEquipo,
    })))
}

/** De una asignación a la llave que la distingue en la base. */
export const llaveAsignacion = (a: { tipo: string; evaluadorId: string; evaluadoId: string }) =>
  `${a.tipo}|${a.evaluadorId}|${a.evaluadoId}`

/** Las asignaciones calculadas que el ciclo todavía no tiene. */
export function asignacionesFaltantes(calculadas: readonly Asignacion[], existentes: readonly FilaAsignacion[]): Asignacion[] {
  const hay = new Set(existentes.map(x => llaveAsignacion({ tipo: x.tipo, evaluadorId: x.evaluador_id, evaluadoId: x.evaluado_id })))
  return calculadas.filter(a => !hay.has(llaveAsignacion(a)))
}

// ── Escrituras ───────────────────────────────────────────────────────────────────

/** Traduce el mensaje de la base a uno para mostrar; el detalle técnico queda en la consola del servidor. */
function traducir(mensaje: string, contexto: string): string {
  if (mensaje.includes('rrhh_eval_ciclos_un_abierto_uq')) return MENSAJE_YA_ABIERTO
  if (mensaje === mensajeSinFilas(SUJETO_CICLO)) return MENSAJE_CICLO_CAMBIO
  console.error(`Evaluaciones: ${contexto} falló:`, mensaje)
  return ERROR_GENERICO_CICLOS
}

export interface DatosCiclo {
  nombre: string
  inicio: string
  cierre: string
}

/** Un ciclo en borrador, en la empresa que se indica (que tiene que estar dentro del ámbito). */
export async function crearCicloEn(
  ambito: Ambito, empresaId: string, datos: DatosCiclo, creadoPor: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const r = await clienteConAmbito(ambito).insertarEnEmpresa('rrhh_eval_ciclos', empresaId, {
    nombre: datos.nombre, inicio: datos.inicio, cierre: datos.cierre, estado: 'borrador', creado_por: creadoPor,
  })
  if (r.error) return { ok: false, error: traducir(r.error, 'crear un ciclo') }
  const id = (r.data[0] as { id?: string } | undefined)?.id
  return id ? { ok: true, id } : { ok: false, error: ERROR_GENERICO_CICLOS }
}

/**
 * Borra lo que un intento anterior de abrir dejó en un ciclo en borrador: las copias de preguntas y
 * las asignaciones. Mientras es borrador nadie pudo contestar nada, y sin esto un reintento con el
 * banco o el padrón cambiados mezclaría lo viejo con lo nuevo (la llave única es por versión, no por
 * pregunta, y sincronizar nunca borra). Cero filas es lo normal en la primera apertura.
 * Las asignaciones primero: no dependen de las copias, y si falla a medias se vuelve a limpiar.
 *
 * OJO (parte 2): borra por ciclo_id sin comprobar estado='borrador'. Dos aperturas simultáneas podrían
 * hacer que la segunda borre las filas vivas de un ciclo que la primera acaba de abrir. La tabla de
 * respuestas debe referenciar las asignaciones con ON DELETE RESTRICT; ver «Para la parte 2» en
 * docs/operacion/evaluaciones-360-parte1.md.
 */
export async function limpiarCicloEnBorrador(ambito: Ambito, cicloId: string): Promise<string | null> {
  const db = clienteConAmbito(ambito)
  for (const tabla of ['rrhh_eval_asignaciones', 'rrhh_eval_ciclo_preguntas'] as const) {
    const error = await db.borrarDonde(tabla, { ciclo_id: cicloId })
    if (error !== null) return traducir(error, 'limpiar el ciclo en borrador')
  }
  return null
}

/**
 * Copia las preguntas al ciclo. Si la base rechaza por llave foránea es que una versión se retiró
 * después de leer el banco (la editaron a mitad de camino): se dice con claridad y se puede reintentar.
 */
export async function copiarPreguntasAlCiclo(
  ambito: Ambito, empresaId: string, cicloId: string, preguntas: readonly PreguntaCopiada[],
): Promise<string | null> {
  const filas = preguntas.map(p => ({
    ciclo_id: cicloId, version_id: p.versionId, seccion_nombre: p.seccionNombre, seccion_orden: p.seccionOrden,
    orden: p.orden, aplica_auto: p.aplicaAuto, aplica_lider: p.aplicaLider, aplica_equipo: p.aplicaEquipo,
  }))
  const error = await clienteConAmbito(ambito).upsertarEnEmpresa('rrhh_eval_ciclo_preguntas', empresaId, filas, {
    onConflict: 'ciclo_id,version_id', ignoreDuplicates: true,
  })
  if (error === null) return null
  if (/foreign key|23503/i.test(error)) return MENSAJE_BANCO_CAMBIO
  return traducir(error, 'copiar las preguntas al ciclo')
}

/** Inserta las asignaciones que falten; las que ya existen no se tocan. */
export async function insertarAsignaciones(
  ambito: Ambito, empresaId: string, cicloId: string, asignaciones: readonly Asignacion[],
): Promise<string | null> {
  const db = clienteConAmbito(ambito)
  for (let i = 0; i < asignaciones.length; i += LOTE) {
    const filas = asignaciones.slice(i, i + LOTE).map(a => ({
      ciclo_id: cicloId, tipo: a.tipo, evaluador_id: a.evaluadorId, evaluado_id: a.evaluadoId,
    }))
    const error = await db.upsertarEnEmpresa('rrhh_eval_asignaciones', empresaId, filas, {
      onConflict: 'ciclo_id,tipo,evaluador_id,evaluado_id', ignoreDuplicates: true,
    })
    if (error !== null) return traducir(error, 'insertar las asignaciones')
  }
  return null
}

/** borrador → abierto. El estado va en el WHERE: si cambió mientras tanto, no escribe. */
export async function marcarAbierto(ambito: Ambito, id: string): Promise<string | null> {
  const e = await clienteConAmbito(ambito).escribir(
    'rrhh_eval_ciclos', id, { estado: 'abierto', abierto_el: new Date().toISOString() }, SUJETO_CICLO, { estado: 'borrador' },
  )
  return e === null ? null : traducir(e, 'abrir el ciclo')
}

/** abierto → cerrado, con el estado en el WHERE. */
export async function marcarCerrado(ambito: Ambito, id: string): Promise<string | null> {
  const e = await clienteConAmbito(ambito).escribir(
    'rrhh_eval_ciclos', id, { estado: 'cerrado', cerrado_el: new Date().toISOString() }, SUJETO_CICLO, { estado: 'abierto' },
  )
  return e === null ? null : traducir(e, 'cerrar el ciclo')
}

/**
 * Agrega a un ciclo ABIERTO las asignaciones que le faltan (alta posterior de una persona, cambio de
 * líder). Solo agrega, nunca borra ni toca las existentes; reintentar no duplica (upsert que ignora
 * duplicados). Es el núcleo de `sincronizarAsignaciones` (la acción del administrador, que pone su
 * guard antes) y de «Mis evaluaciones» (que la corre con el ámbito de la empresa de la persona):
 * por eso NO tiene guard de administrador, y por eso solo se importa desde código de servidor.
 *
 * Un rechazo esperado (ciclo inexistente, no abierto, tipo sin preguntas, escritura fallida) lanza
 * `ErrorSincronizacion` con el mensaje para mostrar; quien llama decide si lo muestra o lo ignora.
 */
export async function sincronizarCiclo(ambito: Ambito, cicloId: string): Promise<{ nuevas: number }> {
  const ciclo = (await getFilasCiclos(ambito)).find(c => c.id === cicloId)
  if (!ciclo) throw new ErrorSincronizacion('Ese ciclo no existe')
  if (ciclo.estado !== 'abierto') throw new ErrorSincronizacion('Solo se sincroniza un ciclo abierto')

  const personas = await getParticipantes(ambito, ciclo.empresa_id)
  const faltantes = asignacionesFaltantes(
    generarAsignaciones(personas), await getAsignacionesDelCiclo(ambito, ciclo.id),
  )
  if (faltantes.length === 0) return { nuevas: 0 }

  // Las preguntas del ciclo ya están congeladas: un tipo sin ninguna no se podría contestar.
  const copiadas = await getPreguntasDelCiclo(ambito, ciclo.id)
  const sinPreguntas = tiposSinPreguntas(
    copiadas.map(p => ({ aplicaAuto: p.aplica_auto, aplicaLider: p.aplica_lider, aplicaEquipo: p.aplica_equipo })),
    faltantes,
  )
  if (sinPreguntas.length > 0) throw new ErrorSincronizacion(mensajeSinPreguntasPara(sinPreguntas))

  const error = await insertarAsignaciones(ambito, ciclo.empresa_id, ciclo.id, faltantes)
  if (error) throw new ErrorSincronizacion(error)
  return { nuevas: faltantes.length }
}
