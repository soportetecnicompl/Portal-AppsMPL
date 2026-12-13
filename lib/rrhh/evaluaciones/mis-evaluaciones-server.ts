import 'server-only'
import { alcanzaAEmpresa, ambitoUna, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { empresaDelSolicitante } from '@/lib/empresas/guard'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId } from '@/lib/rrhh/guard'
import { getPoliticaAutoevaluacion } from '@/lib/rrhh/politicas'
import { cicloAbierto, type TipoEvaluacion } from './dominio'
import { getFilasCiclos, sincronizarCiclo, type FilaCiclo } from './ciclos-server'
import { jefaturaVeAutoevaluacion, laMasReciente } from './firma'
import { progreso, textoDePregunta, type PreguntaDelCuestionario, type RespuestaDada } from './respuestas'

/**
 * Las lecturas de QUIEN RESPONDE una evaluación 360: su lista de «Mis evaluaciones» y el cuestionario
 * de una de sus asignaciones.
 *
 * ── Titularidad ──
 * La da SER el evaluador de la asignación, no un permiso: la persona se resuelve por el correo de la
 * sesión (`miColaboradorId`) y SU empresa (`empresaDelSolicitante`), y el ámbito sale de esa empresa
 * (`ambitoUna`), nunca de una entrada. Toda consulta pide a la base `evaluador_id = la persona` y la
 * vuelve a comprobar en memoria; una asignación ajena o de otra empresa es `null`, no «prohibido».
 *
 * ── Anonimato (regla de lectura acordada con el dueño) ──
 * Lo que alguien responde sobre su líder nunca se devuelve con identidad a nadie más. La ÚNICA lectura
 * de `rrhh_eval_respuestas` de este archivo es por `asignacion_id` de asignaciones que ya se
 * comprobaron propias (el autor leyendo lo suyo), y lo que sale hacia fuera son `RespuestaDada`, que
 * no llevan ni la asignación ni el evaluador. Un test de código fuente lo fija.
 *
 * ── Las preguntas son las del ciclo ──
 * Se arman desde las copias del ciclo y su versión congelada: no se consulta el banco vigente, así
 * que editar una pregunta después de abrir el ciclo no cambia lo que se contesta ni su rango.
 */

export interface AsignacionMia {
  id: string
  tipo: TipoEvaluacion
  estado: 'pendiente' | 'en_curso' | 'enviada'
  enviadaEl: string | null
  evaluado: { id: string; nombre: string; puesto: string | null }
  total: number
  respondidas: number
}

export interface CicloMio {
  id: string
  nombre: string
  cierre: string
  abierto: boolean
}

/** La evaluación que un líder envió sobre la persona (asignación `equipo`, ya `enviada`). */
export interface RecibidaResumen {
  id: string
  cicloNombre: string
  lider: { id: string; nombre: string }
  enviadaEl: string
  firmada: boolean
  esLaMasReciente: boolean
}

export interface MisEvaluaciones {
  ciclo: CicloMio | null
  yo: { id: string; nombre: string } | null
  asignaciones: AsignacionMia[]
  recibidas: RecibidaResumen[]
  /**
   * Los ciclos CERRADOS de la empresa de la persona en los que ella evaluó a su equipo (asignaciones
   * `equipo` propias como evaluadora), del más reciente al más antiguo: donde puede haber resultados
   * de lo que su equipo opina de su liderazgo. Se deriva solo de SUS asignaciones `equipo`; nunca se
   * lee una asignación `lider` para saberlo.
   */
  liderazgo: { cicloId: string; cicloNombre: string }[]
}

export interface CuestionarioDe {
  asignacion: AsignacionMia
  ciclo: CicloMio
  preguntas: PreguntaDelCuestionario[]
  respuestas: RespuestaDada[]
  /** Solo `equipo`, y solo si la política deja a la jefatura verla; si no, `null`. */
  autoevaluacionDeLaPersona: { respuestas: RespuestaDada[] } | null
  /** Solo `equipo`: comentario y plan de acción de la jefatura; `null` para `auto` y `lider`. */
  notas: { comentario: string; plan: string } | null
  /** Solo `equipo`: la persona evaluada ya firmó. */
  firmada: boolean
  /**
   * La firma deja fija esta evaluación. `equipo`: igual a `firmada`. `auto`: la persona ya firmó la
   * evaluación hacia abajo que recibió en ESTE ciclo. `lider`: siempre `false`.
   */
  bloqueadaPorFirma: boolean
}

export interface FilaAsignacionMia {
  id: string
  empresa_id: string
  ciclo_id: string
  tipo: TipoEvaluacion
  estado: AsignacionMia['estado']
  enviada_el: string | null
  evaluador_id: string
  evaluado_id: string
  comentario_jefatura?: string | null
  plan_accion?: string | null
  firmada_el?: string | null
  comentario_colaborador?: string | null
}

interface FilaCicloPreguntaCompleta {
  id: string
  empresa_id: string
  ciclo_id: string
  version_id: string
  seccion_nombre: string
  seccion_orden: number
  orden: number
  aplica_auto: boolean
  aplica_lider: boolean
  aplica_equipo: boolean
}

interface FilaVersionCongelada {
  id: string
  empresa_id: string
  texto: string
  texto_otro: string
  tipo: PreguntaDelCuestionario['tipo']
  niveles: unknown
  obligatoria: boolean
  permite_sin_info: boolean
}

interface FilaPersona {
  id: string
  empresa_id: string
  first_name: string | null
  last_name: string | null
  puesto_id: string | null
}

interface FilaRespuesta {
  asignacion_id: string
  empresa_id: string
  ciclo_pregunta_id: string
  valor: number | null
  sin_info: boolean
  comentario: string | null
}

export const COLUMNAS_ASIGNACION = 'id, empresa_id, ciclo_id, tipo, estado, enviada_el, evaluador_id, evaluado_id, comentario_jefatura, plan_accion, firmada_el, comentario_colaborador'
const COLUMNAS_PREGUNTA = 'id, empresa_id, ciclo_id, version_id, seccion_nombre, seccion_orden, orden, aplica_auto, aplica_lider, aplica_equipo'
const COLUMNAS_VERSION = 'id, empresa_id, texto, texto_otro, tipo, niveles, obligatoria, permite_sin_info'
const COLUMNAS_PERSONA = 'id, empresa_id, first_name, last_name, puesto_id'
const COLUMNAS_RESPUESTA = 'asignacion_id, empresa_id, ciclo_pregunta_id, valor, sin_info, comentario'
const PAGINA = 1000
/** Ids por `.in()`: no desbordar la URL de PostgREST. */
const TROZO = 80
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ORDEN_TIPO: Record<TipoEvaluacion, number> = { auto: 0, lider: 1, equipo: 2 }

type Pagina = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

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

const trozos = <T>(lista: readonly T[]): T[][] => {
  const r: T[][] = []
  for (let i = 0; i < lista.length; i += TROZO) r.push(lista.slice(i, i + TROZO))
  return r
}

/** Quién consulta: su id de padrón y el ámbito de SU empresa. `null` si no está en el padrón. */
export async function quienConsulta(email: string): Promise<{ yoId: string; empresaId: string; ambito: Ambito } | null> {
  const [empresaId, yoId] = await Promise.all([empresaDelSolicitante(email), miColaboradorId(email)])
  if (!empresaId || !yoId) return null
  return { yoId, empresaId, ambito: ambitoUna(empresaId) }
}

const nombreCompleto = (p: FilaPersona) => `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()

/** Nombre y puesto de unas personas (las de la misma empresa que consulta). */
export async function leerPersonas(
  ambito: Ambito, empresaId: string, ids: readonly string[],
): Promise<Map<string, { nombre: string; puesto: string | null }>> {
  const unicos = [...new Set(ids)]
  const filas: FilaPersona[] = []
  for (const lote of trozos(unicos)) {
    const { data, error } = await clienteConAmbito(ambito).tabla('employees', COLUMNAS_PERSONA).in('id', lote)
    if (error) throw new Error(`No se pudieron leer las personas de la evaluación: ${error.message}`)
    filas.push(...((data ?? []) as FilaPersona[]))
  }
  const pedidos = new Set(unicos)
  const validas = filas.filter(p => pedidos.has(p.id) && p.empresa_id === empresaId && alcanzaAEmpresa(ambito, p.empresa_id))

  const conPuesto = validas.some(p => p.puesto_id)
  const puestos = new Map<string, string>()
  if (conPuesto) {
    const { data, error } = await clienteConAmbito(ambito).tabla('rrhh_puestos', 'id, nombre')
    if (error) throw new Error(`No se pudieron leer los puestos: ${error.message}`)
    for (const x of (data ?? []) as { id: string; nombre: string }[]) puestos.set(x.id, x.nombre)
  }
  return new Map(validas.map(p => [p.id, {
    nombre: nombreCompleto(p),
    puesto: (p.puesto_id && puestos.get(p.puesto_id)) || null,
  }]))
}

/** Las preguntas del ciclo con su versión congelada, en el orden de sección y de pregunta de la copia. */
export async function leerPreguntasDelCiclo(
  ambito: Ambito, empresaId: string, cicloId: string,
): Promise<{ copia: FilaCicloPreguntaCompleta; version: FilaVersionCongelada }[]> {
  const copias = (await leerTodo<FilaCicloPreguntaCompleta>('las preguntas del ciclo', (d, h) =>
    clienteConAmbito(ambito).tabla('rrhh_eval_ciclo_preguntas', COLUMNAS_PREGUNTA)
      .eq('ciclo_id', cicloId).order('id').range(d, h)))
    .filter(c => c.ciclo_id === cicloId && c.empresa_id === empresaId && alcanzaAEmpresa(ambito, c.empresa_id))

  const ids = [...new Set(copias.map(c => c.version_id))]
  const versiones = new Map<string, FilaVersionCongelada>()
  for (const lote of trozos(ids)) {
    const { data, error } = await clienteConAmbito(ambito)
      .tabla('rrhh_eval_pregunta_versiones', COLUMNAS_VERSION).in('id', lote)
    if (error) throw new Error(`No se pudieron leer las preguntas del ciclo: ${error.message}`)
    for (const v of (data ?? []) as FilaVersionCongelada[]) {
      if (v.empresa_id === empresaId && alcanzaAEmpresa(ambito, v.empresa_id)) versiones.set(v.id, v)
    }
  }

  return copias.map(copia => {
    const version = versiones.get(copia.version_id)
    // La llave foránea impide que falte: si pasa, es un problema de datos que no se debe ocultar
    // mostrando un cuestionario incompleto que luego se podría enviar.
    if (!version) throw new Error('No se pudieron leer las preguntas del ciclo: falta una versión')
    return { copia, version }
  }).sort((a, b) =>
    a.copia.seccion_orden - b.copia.seccion_orden || a.copia.orden - b.copia.orden
      || (a.copia.id < b.copia.id ? -1 : a.copia.id > b.copia.id ? 1 : 0))
}

/** Las preguntas que le tocan a un tipo de evaluación, con el texto ya resuelto. */
export function preguntasDelTipo(
  todas: { copia: FilaCicloPreguntaCompleta; version: FilaVersionCongelada }[], tipo: TipoEvaluacion,
  /** Qué preguntas entran; por defecto las que aplican al tipo. El texto siempre es el del `tipo`. */
  entran: (c: FilaCicloPreguntaCompleta) => boolean = c =>
    c[({ auto: 'aplica_auto', lider: 'aplica_lider', equipo: 'aplica_equipo' } as const)[tipo]],
): PreguntaDelCuestionario[] {
  return todas.filter(x => entran(x.copia)).map(({ copia, version }) => ({
    id: copia.id,
    seccion: copia.seccion_nombre,
    seccionOrden: copia.seccion_orden,
    orden: copia.orden,
    texto: textoDePregunta({ texto: version.texto, textoOtro: version.texto_otro ?? '' }, tipo),
    tipo: version.tipo,
    niveles: Array.isArray(version.niveles) ? version.niveles.filter((n): n is string => typeof n === 'string') : [],
    obligatoria: version.obligatoria,
    permiteSinInfo: version.permite_sin_info,
  }))
}

const aRespuestaDada = (r: FilaRespuesta): RespuestaDada => ({
  preguntaId: r.ciclo_pregunta_id,
  valor: r.valor,
  sinInfo: r.sin_info === true,
  comentario: r.comentario ?? '',
})

/**
 * Las respuestas de asignaciones que YA se comprobaron propias (`propias`), agrupadas por asignación.
 * Es la única lectura de `rrhh_eval_respuestas`: siempre por `asignacion_id`.
 */
export async function leerRespuestasDeAsignacionesVerificadas(
  ambito: Ambito, empresaId: string, propias: readonly string[],
): Promise<Map<string, RespuestaDada[]>> {
  const porAsignacion = new Map<string, RespuestaDada[]>()
  const permitidas = new Set(propias)
  for (const lote of trozos(propias)) {
    const filas = await leerTodo<FilaRespuesta>('tus respuestas', (d, h) =>
      clienteConAmbito(ambito).tabla('rrhh_eval_respuestas', COLUMNAS_RESPUESTA)
        .in('asignacion_id', lote)
        .order('id')
        .range(d, h))
    for (const f of filas) {
      if (!permitidas.has(f.asignacion_id) || f.empresa_id !== empresaId || !alcanzaAEmpresa(ambito, f.empresa_id)) continue
      const lista = porAsignacion.get(f.asignacion_id) ?? []
      lista.push(aRespuestaDada(f))
      porAsignacion.set(f.asignacion_id, lista)
    }
  }
  return porAsignacion
}

function cicloMio(c: FilaCiclo, hoy: string): CicloMio {
  return { id: c.id, nombre: c.nombre, cierre: c.cierre, abierto: cicloAbierto(c, hoy) }
}

function armarAsignacion(
  f: FilaAsignacionMia,
  personas: Map<string, { nombre: string; puesto: string | null }>,
  preguntas: PreguntaDelCuestionario[],
  respuestas: RespuestaDada[],
): AsignacionMia {
  const p = progreso(preguntas, respuestas)
  const evaluado = personas.get(f.evaluado_id)
  return {
    id: f.id,
    tipo: f.tipo,
    estado: f.estado,
    enviadaEl: f.enviada_el,
    evaluado: { id: f.evaluado_id, nombre: evaluado?.nombre ?? '', puesto: evaluado?.puesto ?? null },
    total: p.total,
    respondidas: p.respondidas,
  }
}

/** Las asignaciones de UN ciclo donde la persona es la evaluadora (pedidas y vueltas a comprobar). */
export async function leerMisAsignacionesDelCiclo(
  ambito: Ambito, empresaId: string, yoId: string, cicloId: string,
): Promise<FilaAsignacionMia[]> {
  return (await leerTodo<FilaAsignacionMia>('tus asignaciones', (d, h) =>
    clienteConAmbito(ambito).tabla('rrhh_eval_asignaciones', COLUMNAS_ASIGNACION)
      .eq('ciclo_id', cicloId)
      .eq('evaluador_id', yoId)
      .order('id')
      .range(d, h)))
    .filter(a => a.evaluador_id === yoId && a.ciclo_id === cicloId && a.empresa_id === empresaId && alcanzaAEmpresa(ambito, a.empresa_id))
}

/**
 * Las evaluaciones hacia abajo YA ENVIADAS donde la persona es la evaluada (asignaciones `equipo`).
 * Nunca toca asignaciones `lider`: pide `tipo = 'equipo'` y `evaluado_id = la persona` a la base y lo
 * vuelve a comprobar en memoria. Los borradores no salen (`estado = 'enviada'`).
 */
export async function leerRecibidasEnviadas(
  ambito: Ambito, empresaId: string, yoId: string, cicloId?: string,
): Promise<FilaAsignacionMia[]> {
  return (await leerTodo<FilaAsignacionMia>('las evaluaciones que recibiste', (d, h) => {
    const q = clienteConAmbito(ambito).tabla('rrhh_eval_asignaciones', COLUMNAS_ASIGNACION)
      .eq('tipo', 'equipo')
      .eq('evaluado_id', yoId)
      .eq('estado', 'enviada')
    return (cicloId ? q.eq('ciclo_id', cicloId) : q).order('id').range(d, h)
  }))
    .filter(a => a.tipo === 'equipo' && a.evaluado_id === yoId && a.estado === 'enviada'
      && (!cicloId || a.ciclo_id === cicloId) && a.empresa_id === empresaId && alcanzaAEmpresa(ambito, a.empresa_id))
}

/** Solo lo necesario para saber en qué ciclos la persona evaluó a su equipo: nada de fechas ni notas. */
const COLUMNAS_EQUIPO_PROPIA = 'id, empresa_id, ciclo_id, tipo, evaluador_id'

/**
 * Los ids de los ciclos (de entre `ciclosIds`) en los que la persona tiene asignaciones `equipo` como
 * evaluadora. Pide `tipo = 'equipo'` y `evaluador_id = la persona` a la base y lo vuelve a comprobar en
 * memoria: nunca toca asignaciones `lider` ni las de otra persona.
 */
async function leerCiclosConMiEquipo(
  ambito: Ambito, empresaId: string, yoId: string, ciclosIds: readonly string[],
): Promise<Set<string>> {
  const permitidos = new Set(ciclosIds)
  if (permitidos.size === 0) return new Set()
  const filas = await leerTodo<Pick<FilaAsignacionMia, 'id' | 'empresa_id' | 'ciclo_id' | 'tipo' | 'evaluador_id'>>(
    'los ciclos de tu equipo', (d, h) =>
      clienteConAmbito(ambito).tabla('rrhh_eval_asignaciones', COLUMNAS_EQUIPO_PROPIA)
        .eq('tipo', 'equipo')
        .eq('evaluador_id', yoId)
        .order('id')
        .range(d, h))
  return new Set(filas
    .filter(a => a.tipo === 'equipo' && a.evaluador_id === yoId && permitidos.has(a.ciclo_id)
      && a.empresa_id === empresaId && alcanzaAEmpresa(ambito, a.empresa_id))
    .map(a => a.ciclo_id))
}

/** La autoevaluación de una persona en un ciclo (evaluador y evaluado son ella), o `null`. */
export async function leerAutoDe(
  ambito: Ambito, empresaId: string, personaId: string, cicloId: string,
): Promise<FilaAsignacionMia | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_eval_asignaciones', COLUMNAS_ASIGNACION)
    .eq('ciclo_id', cicloId)
    .eq('tipo', 'auto')
    .eq('evaluador_id', personaId)
    .eq('evaluado_id', personaId)
  if (error) throw new Error(`No se pudo leer la autoevaluación: ${error.message}`)
  return ((data ?? []) as FilaAsignacionMia[]).find(a =>
    a.tipo === 'auto' && a.evaluador_id === personaId && a.evaluado_id === personaId && a.ciclo_id === cicloId
    && a.empresa_id === empresaId && alcanzaAEmpresa(ambito, a.empresa_id)) ?? null
}

/**
 * «Mis evaluaciones»: el ciclo abierto de la empresa de la persona (o, si no hay, el cerrado más
 * reciente) y las asignaciones donde ELLA es la evaluadora.
 *
 * Con el ciclo abierto vuelve a sincronizar las asignaciones (altas posteriores, cambios de líder):
 * solo agrega, y si falla la pantalla sigue con lo que ya existe. Sin fila en el padrón o sin ciclo
 * devuelve una lista vacía, nunca lanza por eso.
 */
export async function getMisEvaluaciones(email: string): Promise<MisEvaluaciones> {
  const quien = await quienConsulta(email)
  if (!quien) return { ciclo: null, yo: null, asignaciones: [], recibidas: [], liderazgo: [] }
  const { yoId, empresaId, ambito } = quien
  const hoy = fechaEnHonduras()

  const ciclos = (await getFilasCiclos(ambito)).filter(c => c.empresa_id === empresaId)
  // `getFilasCiclos` ya viene del más reciente al más antiguo.
  const elegido = ciclos.find(c => c.estado === 'abierto') ?? ciclos.find(c => c.estado === 'cerrado') ?? null

  if (!elegido) {
    const yo = (await leerPersonas(ambito, empresaId, [yoId])).get(yoId)
    return { ciclo: null, yo: { id: yoId, nombre: yo?.nombre ?? '' }, asignaciones: [], recibidas: [], liderazgo: [] }
  }

  const ciclo = cicloMio(elegido, hoy)
  if (ciclo.abierto) {
    try {
      await sincronizarCiclo(ambito, elegido.id)
    } catch (e) {
      // Solo el mensaje, nunca ids ni nombres.
      console.error('Evaluaciones: no se pudo sincronizar al entrar a Mis evaluaciones:', e instanceof Error ? e.message : e)
    }
  }

  const filas = await leerMisAsignacionesDelCiclo(ambito, empresaId, yoId, elegido.id)

  // Las del ciclo elegido más las enviadas SIN firmar de otros ciclos: nadie pierde la posibilidad de
  // firmar porque el ciclo se cerró o se abrió uno nuevo.
  const nombresCiclo = new Map(ciclos.map(c => [c.id, c.nombre]))
  const enviadas = (await leerRecibidasEnviadas(ambito, empresaId, yoId))
    .filter(a => nombresCiclo.has(a.ciclo_id) && (a.ciclo_id === elegido.id || (a.firmada_el ?? null) === null))

  // Los ciclos cerrados en que la persona evaluó a su equipo: ahí puede ver lo que su equipo opina de
  // su liderazgo. Sin ciclos cerrados no se hace la lectura.
  const cerrados = ciclos.filter(c => c.estado === 'cerrado')
  const [personas, todas, respuestas, conMiEquipo] = await Promise.all([
    leerPersonas(ambito, empresaId, [yoId, ...filas.map(a => a.evaluado_id), ...enviadas.map(a => a.evaluador_id)]),
    filas.length > 0 ? leerPreguntasDelCiclo(ambito, empresaId, elegido.id) : Promise.resolve([]),
    leerRespuestasDeAsignacionesVerificadas(ambito, empresaId, filas.map(a => a.id)),
    leerCiclosConMiEquipo(ambito, empresaId, yoId, cerrados.map(c => c.id)),
  ])
  const liderazgo = cerrados.filter(c => conMiEquipo.has(c.id)).map(c => ({ cicloId: c.id, cicloNombre: c.nombre }))

  const asignaciones = filas
    .map(f => armarAsignacion(f, personas, preguntasDelTipo(todas, f.tipo), respuestas.get(f.id) ?? []))
    .sort((a, b) =>
      ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] || a.evaluado.nombre.localeCompare(b.evaluado.nombre, 'es')
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const masRecientePorCiclo = new Map<string, string | null>()
  for (const cid of new Set(enviadas.map(a => a.ciclo_id))) {
    masRecientePorCiclo.set(cid, laMasReciente(enviadas.filter(a => a.ciclo_id === cid)
      .map(a => ({ id: a.id, estado: a.estado, enviadaEl: a.enviada_el }))))
  }
  const recibidas: RecibidaResumen[] = enviadas
    .filter(a => a.enviada_el !== null)
    .map(a => ({
      id: a.id,
      cicloNombre: nombresCiclo.get(a.ciclo_id) ?? '',
      lider: { id: a.evaluador_id, nombre: personas.get(a.evaluador_id)?.nombre ?? '' },
      enviadaEl: a.enviada_el as string,
      firmada: (a.firmada_el ?? null) !== null,
      esLaMasReciente: a.id === masRecientePorCiclo.get(a.ciclo_id),
    }))
    .sort((a, b) => Date.parse(b.enviadaEl) - Date.parse(a.enviadaEl) || (a.id < b.id ? 1 : -1))

  return { ciclo, yo: { id: yoId, nombre: personas.get(yoId)?.nombre ?? '' }, asignaciones, recibidas, liderazgo }
}

export interface AsignacionPropia extends CuestionarioDe {
  yoId: string
  empresaId: string
  ambito: Ambito
  /** Estado del ciclo en la base; con el `cierre` de `ciclo` decide `puedeResponder`. */
  estadoCiclo: 'borrador' | 'abierto' | 'cerrado'
  /**
   * La firma deja fija esta asignación (el `firmada` de `puedeResponder`). `equipo`: ya se firmó.
   * `auto`: la persona ya firmó una evaluación hacia abajo sobre ella en ESTE ciclo. `lider`: nunca.
   * Lo de la `auto` cuesta una lectura y solo se calcula con `conBloqueoPorFirma` (la ruta de
   * acciones); sin esa opción una `auto` da `false`.
   */
  bloqueadaPorFirma: boolean
}

/**
 * Carga una asignación PROPIA con su cuestionario, o `null` si no existe, no es de esta persona o es
 * de otra empresa: no se distingue para no revelar qué ids existen. Es la base común de
 * `getCuestionario` y del guard de titularidad de las acciones (`exigirMiAsignacion`): la titularidad
 * se resuelve en un solo sitio. `conRespuestas: false` no lee `rrhh_eval_respuestas`.
 */
export async function cargarAsignacionPropia(
  email: string, asignacionId: string,
  opciones: { conRespuestas: boolean; conAutoDeLaPersona?: boolean; conBloqueoPorFirma?: boolean },
): Promise<AsignacionPropia | null> {
  if (typeof asignacionId !== 'string' || !UUID.test(asignacionId)) return null
  const quien = await quienConsulta(email)
  if (!quien) return null
  const { yoId, empresaId, ambito } = quien

  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_eval_asignaciones', COLUMNAS_ASIGNACION)
    .eq('id', asignacionId)
    .eq('evaluador_id', yoId)
  if (error) {
    // Solo el mensaje, nunca ids. Sin lectura no hay cuestionario que mostrar: se trata como no encontrada.
    console.error('Evaluaciones: no se pudo leer la asignación:', error.message)
    return null
  }
  const fila = ((data ?? []) as FilaAsignacionMia[])
    .find(a => a.id === asignacionId && a.evaluador_id === yoId && a.empresa_id === empresaId && alcanzaAEmpresa(ambito, a.empresa_id))
  if (!fila) return null

  const elegido = (await getFilasCiclos(ambito)).find(c => c.id === fila.ciclo_id && c.empresa_id === empresaId)
  if (!elegido) return null

  const [personas, todas, respuestas] = await Promise.all([
    leerPersonas(ambito, empresaId, [fila.evaluado_id]),
    leerPreguntasDelCiclo(ambito, empresaId, elegido.id),
    opciones.conRespuestas
      ? leerRespuestasDeAsignacionesVerificadas(ambito, empresaId, [fila.id])
      : Promise.resolve(new Map<string, RespuestaDada[]>()),
  ])
  const preguntas = preguntasDelTipo(todas, fila.tipo)
  const dadas = respuestas.get(fila.id) ?? []

  // Solo para la evaluación hacia abajo: lo que la jefatura puede ver de la autoevaluación de la
  // persona evaluada. Las respuestas se leen por el id de la autoevaluación VERIFICADA de ESA persona
  // en ESTE ciclo (`leerAutoDe`), nunca por un id de la entrada, y solo si la política lo permite.
  let autoevaluacionDeLaPersona: CuestionarioDe['autoevaluacionDeLaPersona'] = null
  if (fila.tipo === 'equipo' && opciones.conRespuestas && opciones.conAutoDeLaPersona === true) {
    const auto = await leerAutoDe(ambito, empresaId, fila.evaluado_id, fila.ciclo_id)
    const politica = await getPoliticaAutoevaluacion()
    if (auto && jefaturaVeAutoevaluacion(politica, auto.estado)) {
      const deAuto = await leerRespuestasDeAsignacionesVerificadas(ambito, empresaId, [auto.id])
      autoevaluacionDeLaPersona = { respuestas: deAuto.get(auto.id) ?? [] }
    }
  }
  const esEquipo = fila.tipo === 'equipo'
  const firmada = esEquipo && (fila.firmada_el ?? null) !== null

  // La autoevaluación queda fija cuando la persona firmó su evaluación hacia abajo del mismo ciclo.
  // Se pregunta por las `equipo` ENVIADAS con `evaluado_id` = la persona (que en una `auto` verificada
  // es también la evaluadora) y ese ciclo: nunca se lee una asignación `lider`.
  let bloqueadaPorFirma = firmada
  if (fila.tipo === 'auto' && opciones.conBloqueoPorFirma === true) {
    const recibidas = await leerRecibidasEnviadas(ambito, empresaId, yoId, fila.ciclo_id)
    bloqueadaPorFirma = recibidas.some(a => (a.firmada_el ?? null) !== null)
  }

  return {
    asignacion: armarAsignacion(fila, personas, preguntas, dadas),
    ciclo: cicloMio(elegido, fechaEnHonduras()),
    preguntas,
    respuestas: dadas,
    autoevaluacionDeLaPersona,
    notas: esEquipo ? { comentario: fila.comentario_jefatura ?? '', plan: fila.plan_accion ?? '' } : null,
    firmada,
    yoId, empresaId, ambito,
    estadoCiclo: elegido.estado,
    bloqueadaPorFirma,
  }
}

/** El cuestionario de una asignación PROPIA, con lo que ya respondió. `null` si no es de esta persona. */
export async function getCuestionario(email: string, asignacionId: string): Promise<CuestionarioDe | null> {
  const c = await cargarAsignacionPropia(email, asignacionId, { conRespuestas: true, conAutoDeLaPersona: true, conBloqueoPorFirma: true })
  if (!c) return null
  return {
    asignacion: c.asignacion, ciclo: c.ciclo, preguntas: c.preguntas, respuestas: c.respuestas,
    autoevaluacionDeLaPersona: c.autoevaluacionDeLaPersona, notas: c.notas, firmada: c.firmada,
    bloqueadaPorFirma: c.bloqueadaPorFirma,
  }
}
