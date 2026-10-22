import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { getAristasMando, getEmployeeIdsPorEmails } from '@/lib/rrhh/guard'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { esUuid } from '@/lib/rrhh/tramites/guard-tramites'
import type { AristaMando } from '@/lib/rrhh/types'
import { quienMira, type ContextoCasos } from './guard-casos'
import {
  semanaDe, type AccionRastro, type CasoParaReportante, type EstadoCaso, type MensajeParaReportante,
  type MiCasoEnLista, type TipoCaso, type TipoMensaje,
} from './tipos'
import {
  designables, designadosValidos, puede, relacionCon,
  type CandidatoDesignable, type DesignadoVigente, type HechosCaso, type Persona, type Relacion,
} from './visibilidad'

/**
 * Las lecturas de Casos que alimentan al guard: los hechos de cada caso, los receptores por empresa
 * y el organigrama. Quién ve qué lo decide `relacionCon` (visibilidad.ts) con esto.
 *
 * ── Doble cerrojo (molde de Trámites) ──
 * `rrhh_casos`, `rrhh_caso_receptores` y `employees` se leen SOLO con `clienteConAmbito` (salvo el
 * caso de un código, que va por rpc: ver I2 abajo), y cada fila se vuelve a comprobar con
 * `alcanzaAEmpresa`. Las hijas (involucrados, designados, accesos) no tienen
 * `empresa_id`: se piden por ids de casos ya leídos así, por trozos de `TROZO_IDS`, y se vuelven a
 * filtrar por esos ids.
 *
 * ── Lo que NO se lee ──
 * Ni `descripcion`, ni `resolucion`, ni `codigo_hash`: el guard no los necesita y una fila que no los
 * trae no los puede filtrar a ningún lado. El contenido lo leen las vistas, después de la relación.
 * (La única excepción es `casoPorCodigo`, que trae `codigo_hash` para volver a comparar en memoria el
 * hash que buscó, y no lo devuelve.)
 *
 * ── Lo de quien reporta va por rpc (hallazgo I2) ──
 * Un GET de PostgREST lleva sus filtros en la URL, y la URL queda en los registros de Supabase al lado
 * de las lecturas de la sesión: un `codigo_hash=eq.<hash>` o un `caso_id=eq.<caso>` ahí ligaría a
 * quien reporta con su caso. Por eso el caso de un código y los mensajes que ve quien reporta se leen
 * con funciones (`rrhh_casos_por_codigo`, `rrhh_caso_mensajes_para_reportante`): un rpc es un POST y
 * su cuerpo no se registra. La base ya filtra; el servidor igual vuelve a comparar en memoria (el
 * hash, el caso, el tipo y la empresa con `alcanzaAEmpresa`).
 *
 * ── Vacío ≠ falló ──
 * Toda lectura que falla LANZA, con un mensaje propio: nunca el `message` ni el `details` de la base
 * (un "Failing row contains (...)" trae correo, hash o descripción). Una lectura que llega al
 * `max_rows` de PostgREST también lanza: quedaría incompleta sin decirlo, y un designado o un
 * excusado que falta cambia quién ve el caso.
 *
 * ── Orden ──
 * Siempre explícito, nunca el físico: los casos por `creado_dia desc, id` (el `id` es la columna única
 * que hace estable la paginación); las hijas por `id`.
 *
 * Sin `console`: el único del módulo es `registrarFallo` (registro.ts), y lo llama quien atrapa.
 */

/** Un `in()` con cientos de uuids pasa el largo de URL que acepta la API: se lee por trozos. */
const TROZO_IDS = 80
/** El `max_rows` de PostgREST: una lectura nunca trae más, aunque pida más, y no avisa. */
const MAX_FILAS = 1000
const COLUMNAS_CASO = 'id,empresa_id,tipo,estado,creado_dia,reportado_por_employee_id'
const ERROR_ACCESO = 'No se pudo registrar el acceso al caso'

/**
 * Lo que el guard sabe de un caso. SOLO SERVIDOR: nunca cruza a un componente cliente (`hechos.reportadoPor`
 * liga el caso con su autor, y `hechos` lleva involucrados y correos). A una pantalla va `filaMinima` o
 * una vista armada para esa relación.
 */
export interface FilaCaso {
  id: string
  empresaId: string
  tipo: TipoCaso
  estado: EstadoCaso
  creadoDia: string
  conNombre: boolean
  hechos: HechosCaso
}

interface FilaBaseCaso {
  id: string
  empresa_id: string
  tipo: TipoCaso
  estado: EstadoCaso
  creado_dia: string
  reportado_por_employee_id: string | null
}

type Respuesta = { data: unknown[] | null; error: unknown }

function falla(que: string): never {
  throw new Error(`No se pudieron leer ${que}`)
}

/** Las filas de una respuesta, o lanza si falló o si llegó al `max_rows`. También la usan los receptores. */
export function filasDe<T>(r: Respuesta, que: string): T[] {
  if (r.error) falla(que)
  const filas = (r.data ?? []) as T[]
  if (filas.length >= MAX_FILAS) falla(`${que}: pasan de ${MAX_FILAS} y quedarían incompletos`)
  return filas
}

/** Las filas de una lectura por rpc: como `filasDe`, y además lanza si no devolvió una lista. */
function filasDeRpc<T>(r: { data: unknown; error: unknown }, que: string): T[] {
  if (r.error || !Array.isArray(r.data)) falla(que)
  return filasDe<T>({ data: r.data as unknown[], error: null }, que)
}

function trozos<T>(xs: readonly T[]): T[][] {
  const salida: T[][] = []
  for (let i = 0; i < xs.length; i += TROZO_IDS) salida.push(xs.slice(i, i + TROZO_IDS))
  return salida
}

const porDiaEId = (a: FilaBaseCaso, b: FilaBaseCaso) =>
  a.creado_dia === b.creado_dia ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.creado_dia < b.creado_dia ? 1 : -1

/** Las filas de `rrhh_casos` del ámbito (todas, paginando, o las de esos ids). */
async function leerFilasCaso(ambito: Ambito, ids?: readonly string[]): Promise<FilaBaseCaso[]> {
  const db = clienteConAmbito(ambito)
  const filas: FilaBaseCaso[] = []
  if (ids === undefined) {
    for (let desde = 0; ; desde += MAX_FILAS) {
      const r = await db.tabla('rrhh_casos', COLUMNAS_CASO)
        .order('creado_dia', { ascending: false })
        .order('id')
        .range(desde, desde + MAX_FILAS - 1)
      if (r.error) falla('los casos')
      const pagina = (r.data ?? []) as FilaBaseCaso[]
      filas.push(...pagina)
      if (pagina.length < MAX_FILAS) break
    }
  } else {
    // Postgres devuelve el uuid en minúsculas; un id que no es uuid no se consulta (sería otro error).
    const pedidos = [...new Set(ids.filter(esUuid).map(i => i.toLowerCase()))]
    for (const trozo of trozos(pedidos)) {
      const delTrozo = new Set(trozo)
      const r = await db.tabla('rrhh_casos', COLUMNAS_CASO)
        .in('id', trozo)
        .order('creado_dia', { ascending: false })
        .order('id')
      filas.push(...filasDe<FilaBaseCaso>(r, 'los casos').filter(f => delTrozo.has(f.id)))
    }
  }
  const unicas = new Map<string, FilaBaseCaso>()
  for (const f of filas) if (alcanzaAEmpresa(ambito, f.empresa_id)) unicas.set(f.id, f)
  return [...unicas.values()].sort(porDiaEId)
}

interface Hijas {
  involucrados: Map<string, Set<string>>
  designados: Map<string, Set<string>>
  excusados: Map<string, Set<string>>
}

function anotar(mapa: Map<string, Set<string>>, casoId: string, valor: string) {
  const s = mapa.get(casoId) ?? new Set<string>()
  s.add(valor)
  mapa.set(casoId, s)
}

/** Involucrados de la lista, designados vigentes y excusados de casos YA leídos con ámbito. */
async function leerHijas(ids: readonly string[]): Promise<Hijas> {
  const hijas: Hijas = { involucrados: new Map(), designados: new Map(), excusados: new Map() }
  const sb = getSupabase()
  for (const trozo of trozos(ids)) {
    const delTrozo = new Set(trozo)
    const [inv, des, acc] = await Promise.all([
      sb.from('rrhh_caso_involucrados').select('caso_id,employee_id').in('caso_id', trozo).order('id'),
      sb.from('rrhh_caso_designados').select('caso_id,employee_id,quitado_dia')
        .in('caso_id', trozo).is('quitado_dia', null).order('id'),
      sb.from('rrhh_caso_accesos').select('caso_id,actor_email,accion')
        .in('caso_id', trozo).eq('accion', 'excusarse').order('id'),
    ])
    // Involucrados y excusados se anotan por su `caso_id` y solo se consultan con el id de un caso ya
    // leído con ámbito (`leerCasos`): una fila de otro caso que se cuele no llega a ningún resultado.
    // Los designados sí se recortan al trozo: con ellos se van a leer fichas y usuarios.
    for (const f of filasDe<{ caso_id: string; employee_id: string | null }>(inv, 'los involucrados')) {
      // El nombre libre (sin ficha) no se cruza: solo cuentan las fichas.
      if (f.employee_id) anotar(hijas.involucrados, f.caso_id, f.employee_id)
    }
    for (const f of filasDe<{ caso_id: string; employee_id: string; quitado_dia: string | null }>(des, 'los designados')) {
      if (delTrozo.has(f.caso_id) && f.quitado_dia === null && f.employee_id) anotar(hijas.designados, f.caso_id, f.employee_id)
    }
    for (const f of filasDe<{ caso_id: string; actor_email: string; accion: string }>(acc, 'los accesos')) {
      if (f.accion === 'excusarse' && f.actor_email) {
        anotar(hijas.excusados, f.caso_id, normalizarEmail(f.actor_email))
      }
    }
  }
  return hijas
}

interface Ficha {
  email: string
  empresaId: string
  /** Usuario del portal activo que puede entrar a RRHH (fila de acceso explícita o super admin). */
  habilitado: boolean
}

/**
 * Las fichas ACTIVAS (dentro del ámbito) de esas personas, y si cada una puede entrar a RRHH. Una
 * persona sin ficha activa no aparece. Un correo con comillas o barra invertida rompe el `in()` de
 * postgrest-js: esa persona queda sin habilitar (falla cerrado).
 */
async function fichasActivas(ambito: Ambito, employeeIds: readonly string[]): Promise<Map<string, Ficha>> {
  const fichas = new Map<string, Ficha>()
  const db = clienteConAmbito(ambito)
  for (const trozo of trozos([...new Set(employeeIds)])) {
    const delTrozo = new Set(trozo)
    const r = await db.tabla('employees', 'id,email,empresa_id,status').in('id', trozo).eq('status', 'active').order('id')
    for (const f of filasDe<{ id: string; email: string | null; empresa_id: string | null; status: string }>(r, 'las fichas')) {
      const email = normalizarEmail(f.email ?? '')
      // La empresa de la ficha se compara después con la del caso o la del receptor, ya en el ámbito.
      if (!delTrozo.has(f.id) || f.status !== 'active' || !email || !f.empresa_id) continue
      fichas.set(f.id, { email, empresaId: f.empresa_id, habilitado: false })
    }
  }
  const correos = [...new Set([...fichas.values()].map(f => f.email))].filter(c => !/["\\]/.test(c))
  const habilitados = await correosConAccesoARrhh(correos)
  for (const f of fichas.values()) f.habilitado = habilitados.has(f.email)
  return fichas
}

/**
 * De esos correos, los de usuarios del portal ACTIVOS que pueden entrar a RRHH. También la usa la
 * lista de receptores (receptores-server.ts): un receptor "vigente" se mide con esta misma regla.
 */
export async function correosConAccesoARrhh(correos: readonly string[]): Promise<Set<string>> {
  const sb = getSupabase()
  const usuarios = new Map<string, { email: string; superAdmin: boolean }>()
  for (const trozo of trozos(correos)) {
    const pedidos = new Set(trozo)
    const r = await sb.from('portal_users').select('id,email,active,is_super_admin').in('email', trozo).order('id')
    for (const u of filasDe<{ id: string; email: string; active: boolean; is_super_admin: boolean }>(r, 'los usuarios')) {
      const email = normalizarEmail(u.email ?? '')
      if (u.active === true && pedidos.has(email)) usuarios.set(u.id, { email, superAdmin: u.is_super_admin === true })
    }
  }
  const conAcceso = new Set<string>()
  for (const u of usuarios.values()) if (u.superAdmin) conAcceso.add(u.email)
  for (const trozo of trozos([...usuarios.keys()])) {
    const r = await sb.from('user_portal_access').select('user_id,portal_id').in('user_id', trozo).eq('portal_id', 'rrhh').order('id')
    for (const a of filasDe<{ user_id: string; portal_id: string }>(r, 'los accesos al portal')) {
      const u = usuarios.get(a.user_id)
      if (u && a.portal_id === 'rrhh') conAcceso.add(u.email)
    }
  }
  return conAcceso
}

/**
 * Los casos del ámbito (todos, o los de esos ids) con sus hechos, del día más nuevo al más viejo.
 * Un designado vigente es `activo` solo con ficha activa en la empresa DEL CASO y usuario del portal
 * activo con acceso a RRHH: si no, es como si no estuviera y el caso puede caer en hueco.
 */
export async function leerCasos(ambito: Ambito, ids?: readonly string[]): Promise<FilaCaso[]> {
  const filas = await leerFilasCaso(ambito, ids)
  if (filas.length === 0) return []
  const hijas = await leerHijas(filas.map(f => f.id))
  const fichas = await fichasActivas(ambito, [...hijas.designados.values()].flatMap(s => [...s]))
  return filas.map((f): FilaCaso => {
    const designados = [...(hijas.designados.get(f.id) ?? [])].map((employeeId): DesignadoVigente => {
      const p = fichas.get(employeeId)
      return { employeeId, email: p?.email ?? '', activo: !!p && p.habilitado && p.empresaId === f.empresa_id }
    })
    return {
      id: f.id,
      empresaId: f.empresa_id,
      tipo: f.tipo,
      estado: f.estado,
      creadoDia: f.creado_dia,
      conNombre: f.reportado_por_employee_id !== null,
      hechos: {
        id: f.id,
        empresaId: f.empresa_id,
        estado: f.estado,
        reportadoPor: f.reportado_por_employee_id,
        involucrados: [...(hijas.involucrados.get(f.id) ?? [])],
        designados,
        excusados: [...(hijas.excusados.get(f.id) ?? [])],
      },
    }
  })
}

/**
 * Los receptores que cuentan, por empresa (Ruling 5): ficha activa en ESA empresa y usuario del
 * portal activo con acceso a RRHH. Quien deja de cumplirlo no cuenta, y puede abrir el hueco.
 */
export async function getReceptoresPorEmpresa(ambito: Ambito): Promise<Map<string, Persona[]>> {
  const r = await clienteConAmbito(ambito).tabla('rrhh_caso_receptores', 'id,empresa_id,employee_id').order('id')
  const filas = filasDe<{ empresa_id: string; employee_id: string }>(r, 'los receptores')
    .filter(f => alcanzaAEmpresa(ambito, f.empresa_id))
  const fichas = await fichasActivas(ambito, filas.map(f => f.employee_id))
  const mapa = new Map<string, Persona[]>()
  for (const f of filas) {
    const p = fichas.get(f.employee_id)
    if (!p || !p.habilitado || p.empresaId !== f.empresa_id) continue
    const lista = mapa.get(f.empresa_id) ?? []
    if (!lista.some(x => x.employeeId === f.employee_id)) lista.push({ employeeId: f.employee_id, email: p.email, empresaId: f.empresa_id })
    mapa.set(f.empresa_id, lista)
  }
  return mapa
}

/**
 * Todo lo que `relacionCon` necesita, con el ámbito de la persona. SOLO SERVIDOR, como `FilaCaso`:
 * nada de esto cruza a un componente cliente. Con casos y el organigrama vacío
 * lanza: `getAristasMando` no avisa si su lectura falla, y sin organigrama la jefatura de un
 * involucrado no se detecta (falla cerrado).
 */
export async function getEntorno(ctx: ContextoCasos, ids?: readonly string[]): Promise<Entorno> {
  return entornoDeAmbito(ctx.ambito, ids)
}

export interface Entorno { casos: FilaCaso[]; receptores: Map<string, Persona[]>; aristas: AristaMando[] }

/**
 * `getEntorno` para un ámbito sin sesión: la corrida diaria de avisos (avisos-casos-server.ts), que
 * pasa las empresas activas del grupo. Las mismas lecturas y el mismo cierre ante un organigrama vacío.
 */
export async function entornoDeAmbito(ambito: Ambito, ids?: readonly string[]): Promise<Entorno> {
  const [casos, receptores, aristas] = await Promise.all([
    leerCasos(ambito, ids),
    getReceptoresPorEmpresa(ambito),
    getAristasMando(),
  ])
  if (casos.length > 0 && aristas.length === 0) falla('el organigrama')
  if (aristas.length >= MAX_FILAS) falla(`el organigrama: pasa de ${MAX_FILAS} fichas y pudo llegar recortado`)
  return { casos, receptores, aristas }
}

/**
 * La relación de la sesión con UN caso. null = no existe para ti: inexistente, de otra empresa, id
 * inválido o sin relación, con las mismas lecturas en los dos primeros casos.
 */
export async function relacionConCaso(
  ctx: ContextoCasos, casoId: string,
): Promise<{ caso: FilaCaso; relacion: Relacion } | null> {
  if (!esUuid(casoId)) return null
  const id = casoId.toLowerCase()
  const { casos, receptores, aristas } = await getEntorno(ctx, [id])
  const caso = casos.find(c => c.id === id)
  if (!caso) return null
  const relacion = relacionCon(quienMira(ctx), caso.hechos, receptores.get(caso.empresaId) ?? [], aristas)
  return relacion === 'ninguna' ? null : { caso, relacion }
}

/**
 * La fila mínima de un caso (Ruling 7): tipo, semana (nunca el día), con nombre o anónimo, estado y
 * los designados que cuentan. Sin quién reportó, sin involucrados, sin contenido. null para una
 * relación sin `ver_fila`. Pura; los nombres de los designados los resuelve quien pinta.
 */
export interface FilaMinima {
  id: string
  tipo: TipoCaso
  semana: string
  conNombre: boolean
  estado: EstadoCaso
  /** employee_id de los designados vigentes, activos y sin conflicto. */
  designados: string[]
}

export function filaMinima(caso: FilaCaso, relacion: Relacion, aristas: readonly AristaMando[]): FilaMinima | null {
  if (!puede(relacion, 'ver_fila')) return null
  return {
    id: caso.id,
    tipo: caso.tipo,
    semana: semanaDe(caso.creadoDia),
    conNombre: caso.conNombre,
    estado: caso.estado,
    designados: designadosQueCuentan(caso, aristas),
  }
}

/** Los designados que cuentan: activos y sin conflicto (un excusado sin `quitado_dia` no sale). */
function designadosQueCuentan(caso: FilaCaso, aristas: readonly AristaMando[]): string[] {
  return designadosValidos(caso.hechos, aristas).map(d => d.employeeId)
}

/** Qué relación hace falta para dejar cada fila del rastro. La regla es `puede`, de visibilidad.ts. */
const PUEDE_REGISTRAR: Record<AccionRastro, (r: Relacion) => boolean> = {
  abrir: r => puede(r, 'abrir_recepcion') || puede(r, 'leer_completo'),
  no_involucrado: r => puede(r, 'ver_fila'),
  excusarse: r => puede(r, 'ver_fila'),
  designar: r => puede(r, 'designar'),
  quitar_designado: r => puede(r, 'designar'),
  // Designar pasa un caso nuevo a en_atencion; resolver y archivar son del designado.
  cambiar_estado: r => puede(r, 'cambiar_estado') || puede(r, 'designar'),
}
const CON_OBJETIVO: ReadonlySet<AccionRastro> = new Set<AccionRastro>(['designar', 'quitar_designado'])

/**
 * Una fila del rastro (`rrhh_caso_accesos`): quién de RRHH abrió o movió el caso. Solo con una
 * relación ya resuelta por `relacionConCaso`: el actor es la sesión y el caso es el de la relación, y
 * la acción tiene que ser coherente con esa relación. `designar` y `quitar_designado` llevan objetivo;
 * las demás, no. La hora la pone la base. Devuelve null o un error genérico, nunca el de la base.
 */
export async function registrarAcceso(
  ctx: ContextoCasos,
  resuelta: { caso: FilaCaso; relacion: Relacion },
  accion: AccionRastro,
  objetivo?: string,
): Promise<string | null> {
  const actor = normalizarEmail(ctx.email ?? '')
  const casoId = resuelta.caso.id
  const regla = Object.hasOwn(PUEDE_REGISTRAR, accion) ? PUEDE_REGISTRAR[accion] : null
  const objetivoValido = CON_OBJETIVO.has(accion) ? esUuid(objetivo) : objetivo === undefined
  if (!regla || !regla(resuelta.relacion) || !esUuid(casoId) || !actor || !objetivoValido) return ERROR_ACCESO
  const { error } = await getSupabase().from('rrhh_caso_accesos').insert({
    caso_id: casoId.toLowerCase(),
    actor_email: actor,
    accion,
    objetivo_employee_id: objetivo === undefined ? null : objetivo.toLowerCase(),
  })
  return error ? ERROR_ACCESO : null
}

// ════════════════════════════════════════════════════════════════════════════════
// Lo que lee y escribe RRHH AL ATENDER (atencion-actions.ts y las pantallas de la bandeja).
//
// Todo parte de una relación ya resuelta con `relacionCon` (por caso, `relacionConCaso` con el MISMO
// ctx): estas funciones no la vuelven a comprobar, salvo `getBandeja` y `getVistaAtencion`, que son
// las puertas de las pantallas. La bandeja sale de `filaMinima` (sin día exacto, sin contenido, sin
// quién reportó); la recepción no trae quién reportó (Ruling 19); el contenido completo es solo del
// designado. Toda apertura deja `abrir` en el rastro ANTES de leer el contenido: sin rastro, no hay
// contenido. La declaración "no estoy involucrado/a" (Ruling 8) es la fila `no_involucrado` del
// rastro, por caso y por correo.
// ════════════════════════════════════════════════════════════════════════════════

/** Lo que se muestra de una ficha que no se puede leer (Ruling 2: sin FK, la ficha puede faltar). */
const FUERA_DEL_PADRON = 'Persona que ya no está en el padrón'
const ROLES_DESIGNABLES: ReadonlySet<string> = new Set(['admin_rrhh', 'analista_rrhh'])

type RelacionDeBandeja = 'designado' | 'receptor' | 'gestor' | 'respaldo'
const DE_BANDEJA: ReadonlySet<Relacion> = new Set<Relacion>(['designado', 'receptor', 'gestor', 'respaldo'])

export interface ConNombre { employeeId: string; nombre: string }

export interface FilaBandeja {
  id: string
  tipo: TipoCaso
  semana: string
  conNombre: boolean
  estado: EstadoCaso
  relacion: RelacionDeBandeja
  designados: ConNombre[]
  declarado: boolean
}

export interface VistaRecepcion {
  id: string
  tipo: TipoCaso
  semana: string
  conNombre: boolean
  fechaHechos: string | null
  descripcion: string
  involucrados: string[]
  documentos: { id: string; nombre: string }[]
}

export interface VistaAtencion extends Omit<VistaRecepcion, 'semana'> {
  estado: EstadoCaso
  creadoDia: string
  /** El nombre de quien reportó con nombre; null si es anónimo. */
  reportadoPor: string | null
  mensajes: { n: number; tipo: TipoMensaje; texto: string; dia: string; autor: string | null }[]
  designados: ConNombre[]
  resolucion: string | null
  resueltoDia: string | null
}

type FilaNombre = { id: string; empresa_id: string | null; first_name: string | null; last_name: string | null }
const nombreDe = (f: { first_name: string | null; last_name: string | null }) => `${f.first_name ?? ''} ${f.last_name ?? ''}`.trim()
const porId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Los nombres de esas fichas, leídas con el ámbito. La que no se lee no está en el mapa. */
async function nombresDe(ambito: Ambito, ids: readonly string[]): Promise<Map<string, string>> {
  const nombres = new Map<string, string>()
  const db = clienteConAmbito(ambito)
  for (const trozo of trozos([...new Set(ids.filter(esUuid).map(i => i.toLowerCase()))])) {
    const delTrozo = new Set(trozo)
    const r = await db.tabla('employees', 'id,empresa_id,first_name,last_name').in('id', trozo).order('id')
    for (const f of filasDe<FilaNombre>(r, 'los nombres')) {
      if (delTrozo.has(f.id) && !!f.empresa_id && alcanzaAEmpresa(ambito, f.empresa_id)) nombres.set(f.id, nombreDe(f))
    }
  }
  return nombres
}

const conNombres = (ids: readonly string[], nombres: ReadonlyMap<string, string>): ConNombre[] =>
  ids.map(employeeId => ({ employeeId, nombre: nombres.get(employeeId) ?? FUERA_DEL_PADRON }))

/** De esos casos, en los que ese correo ya declaró no estar involucrado. */
async function declaradosEn(casoIds: readonly string[], email: string): Promise<Set<string>> {
  const correo = normalizarEmail(email)
  const declarados = new Set<string>()
  if (!correo) return declarados
  // Una fila de otro caso que se cuele no cambia nada: el resultado solo se consulta con esos ids.
  for (const trozo of trozos([...new Set(casoIds.filter(esUuid).map(i => i.toLowerCase()))])) {
    const r = await getSupabase().from('rrhh_caso_accesos').select('caso_id,actor_email,accion')
      .in('caso_id', trozo).eq('actor_email', correo).eq('accion', 'no_involucrado').order('id')
    for (const f of filasDe<{ caso_id: string; actor_email: string; accion: string }>(r, 'las declaraciones')) {
      if (f.accion === 'no_involucrado' && normalizarEmail(f.actor_email) === correo) declarados.add(f.caso_id)
    }
  }
  return declarados
}

/** ¿Ese correo ya declaró no estar involucrado en ese caso? (Ruling 8). */
export async function yaDeclaro(casoId: string, email: string): Promise<boolean> {
  if (!esUuid(casoId)) return false
  return (await declaradosEn([casoId], email)).has(casoId.toLowerCase())
}

/**
 * La bandeja de la sesión: la fila mínima de cada caso con el que tiene una relación de RRHH, por
 * semana (de la más nueva) y luego por id: nunca por día, que delataría cuál llegó antes. Quien
 * reporta no ve aquí sus casos (eso es Mis casos).
 */
export async function getBandeja(ctx: ContextoCasos): Promise<FilaBandeja[]> {
  const { casos, receptores, aristas } = await getEntorno(ctx)
  const q = quienMira(ctx)
  const filas: { fila: FilaMinima; relacion: RelacionDeBandeja }[] = []
  for (const caso of casos) {
    const relacion = relacionCon(q, caso.hechos, receptores.get(caso.empresaId) ?? [], aristas)
    const fila = DE_BANDEJA.has(relacion) ? filaMinima(caso, relacion, aristas) : null
    if (fila) filas.push({ fila, relacion: relacion as RelacionDeBandeja })
  }
  if (filas.length === 0) return []
  const [nombres, declarados] = await Promise.all([
    nombresDe(ctx.ambito, filas.flatMap(f => f.fila.designados)),
    declaradosEn(filas.map(f => f.fila.id), ctx.email),
  ])
  return filas
    .map(({ fila, relacion }): FilaBandeja => ({
      id: fila.id,
      tipo: fila.tipo,
      semana: fila.semana,
      conNombre: fila.conNombre,
      estado: fila.estado,
      relacion,
      designados: conNombres(fila.designados, nombres),
      declarado: declarados.has(fila.id),
    }))
    .sort((a, b) => (a.semana === b.semana ? porId(a, b) : a.semana < b.semana ? 1 : -1))
}

/** Columnas de contenido de UN caso ya resuelto, leídas con el ámbito. Lanza si no está. */
async function leerContenido<T>(ctx: ContextoCasos, caso: FilaCaso, columnas: string): Promise<T> {
  const r = await clienteConAmbito(ctx.ambito).tabla('rrhh_casos', `id,empresa_id,${columnas}`).eq('id', caso.id).order('id')
  const fila = filasDe<{ id: string; empresa_id: string } & T>(r, 'el caso')
    .find(f => f.id === caso.id && f.empresa_id === caso.empresaId && alcanzaAEmpresa(ctx.ambito, f.empresa_id))
  if (!fila) falla('el caso')
  return fila
}

type FilaInvolucrado = { id: string; caso_id: string; employee_id: string | null; nombre_libre: string | null }

async function involucradosDe(casoId: string): Promise<FilaInvolucrado[]> {
  const r = await getSupabase().from('rrhh_caso_involucrados').select('id,caso_id,employee_id,nombre_libre')
    .eq('caso_id', casoId).order('id')
  return filasDe<FilaInvolucrado>(r, 'los involucrados').filter(f => f.caso_id === casoId).sort(porId)
}

const nombresDeInvolucrados = (filas: readonly FilaInvolucrado[], nombres: ReadonlyMap<string, string>) =>
  filas.map(f => (f.employee_id ? (nombres.get(f.employee_id) ?? FUERA_DEL_PADRON) : (f.nombre_libre ?? FUERA_DEL_PADRON)))

/**
 * Quién subió cada documento. El receptor (Rulings 7 y 19) solo ve lo que trajo quien reporta: lo que
 * subió RRHH es parte de la atención, y un gestor que quita a todos los designados vuelve a ser
 * receptor sin ganar acceso a eso.
 */
type DeQuien = 'todos' | 'quien_reporta'

/** Los documentos del caso (id y nombre), por día y luego por id. */
async function documentosDe(casoId: string, deQuien: DeQuien): Promise<{ id: string; nombre: string }[]> {
  let q = getSupabase().from('rrhh_caso_documentos').select('id,caso_id,nombre,creado_dia,subido_por').eq('caso_id', casoId)
  if (deQuien === 'quien_reporta') q = q.eq('subido_por', 'quien_reporta')
  const r = await q.order('creado_dia').order('id')
  return filasDe<{ id: string; caso_id: string; nombre: string; creado_dia: string; subido_por: string }>(r, 'los documentos')
    .filter(f => f.caso_id === casoId && (deQuien === 'todos' || f.subido_por === 'quien_reporta'))
    .sort((a, b) => (a.creado_dia === b.creado_dia ? porId(a, b) : a.creado_dia < b.creado_dia ? -1 : 1))
    .map(f => ({ id: f.id, nombre: f.nombre }))
}

/**
 * Lo que ve el receptor al abrir (Ruling 19): tipo, semana, fecha de los hechos, descripción,
 * involucrados y los documentos de quien reporta (nunca los de RRHH). Nunca quién reportó, ni el
 * código, ni la resolución. El llamador ya comprobó `abrir_recepcion` y la declaración, y dejó
 * `abrir` en el rastro.
 */
export async function vistaDeRecepcion(ctx: ContextoCasos, caso: FilaCaso): Promise<VistaRecepcion> {
  const [contenido, involucrados, documentos] = await Promise.all([
    leerContenido<{ descripcion: string; fecha_hechos: string | null }>(ctx, caso, 'descripcion,fecha_hechos'),
    involucradosDe(caso.id),
    documentosDe(caso.id, 'quien_reporta'),
  ])
  const nombres = await nombresDe(ctx.ambito, involucrados.flatMap(f => (f.employee_id ? [f.employee_id] : [])))
  return {
    id: caso.id,
    tipo: caso.tipo,
    semana: semanaDe(caso.creadoDia),
    conNombre: caso.conNombre,
    fechaHechos: contenido.fecha_hechos,
    descripcion: contenido.descripcion,
    involucrados: nombresDeInvolucrados(involucrados, nombres),
    documentos,
  }
}

type FilaMensaje = { id: string; caso_id: string; n: number; tipo: TipoMensaje; texto: string; autor_employee_id: string | null; creado_dia: string }

/**
 * El caso completo, para el designado que ya declaró; null para cualquier otra relación o sin
 * declarar. Deja `abrir` en el rastro antes de leer el contenido (y lanza si no pudo).
 */
export async function getVistaAtencion(ctx: ContextoCasos, id: string): Promise<VistaAtencion | null> {
  const resuelta = await relacionConCaso(ctx, id)
  if (!resuelta || !puede(resuelta.relacion, 'leer_completo')) return null
  const { caso } = resuelta
  if (!(await yaDeclaro(caso.id, ctx.email))) return null
  const error = await registrarAcceso(ctx, resuelta, 'abrir')
  if (error) throw new Error(error)

  const r = getSupabase().from('rrhh_caso_mensajes').select('id,caso_id,n,tipo,texto,autor_employee_id,creado_dia')
    .eq('caso_id', caso.id).order('n')
  const [contenido, involucrados, documentos, respuesta] = await Promise.all([
    leerContenido<{ descripcion: string; fecha_hechos: string | null; resolucion: string | null; resuelto_dia: string | null }>(
      ctx, caso, 'descripcion,fecha_hechos,resolucion,resuelto_dia'),
    involucradosDe(caso.id),
    documentosDe(caso.id, 'todos'),
    r,
  ])
  const mensajes = filasDe<FilaMensaje>(respuesta, 'los mensajes').filter(m => m.caso_id === caso.id).sort((a, b) => a.n - b.n)
  const designados = designadosQueCuentan(caso, await aristasCompletas())
  const nombres = await nombresDe(ctx.ambito, [
    ...designados,
    ...involucrados.flatMap(f => (f.employee_id ? [f.employee_id] : [])),
    ...mensajes.flatMap(m => (m.autor_employee_id ? [m.autor_employee_id] : [])),
    ...(caso.hechos.reportadoPor ? [caso.hechos.reportadoPor] : []),
  ])
  const nombre = (employeeId: string) => nombres.get(employeeId) ?? FUERA_DEL_PADRON
  return {
    id: caso.id,
    tipo: caso.tipo,
    conNombre: caso.conNombre,
    estado: caso.estado,
    creadoDia: caso.creadoDia,
    fechaHechos: contenido.fecha_hechos,
    descripcion: contenido.descripcion,
    involucrados: nombresDeInvolucrados(involucrados, nombres),
    documentos,
    reportadoPor: caso.hechos.reportadoPor ? nombre(caso.hechos.reportadoPor) : null,
    mensajes: mensajes.map(m => ({
      n: m.n, tipo: m.tipo, texto: m.texto, dia: m.creado_dia, autor: m.autor_employee_id ? nombre(m.autor_employee_id) : null,
    })),
    designados: conNombres(designados, nombres),
    resolucion: contenido.resolucion,
    resueltoDia: contenido.resuelto_dia,
  }
}

/** Sin organigrama completo la jefatura de un involucrado no se detecta: falla cerrado. */
function comprobarOrganigrama(aristas: readonly AristaMando[]): void {
  if (aristas.length === 0) falla('el organigrama')
  if (aristas.length >= MAX_FILAS) falla(`el organigrama: pasa de ${MAX_FILAS} fichas y pudo llegar recortado`)
}

async function aristasCompletas(): Promise<AristaMando[]> {
  const aristas = await getAristasMando()
  comprobarOrganigrama(aristas)
  return aristas
}

/** Correos de usuarios del portal ACTIVOS con fila explícita admin_rrhh o analista_rrhh de RRHH. */
async function correosConRolDesignable(): Promise<Set<string>> {
  const sb = getSupabase()
  const r = await sb.from('user_portal_access').select('user_id,portal_id,role')
    .eq('portal_id', 'rrhh').in('role', [...ROLES_DESIGNABLES]).order('id')
  const ids = filasDe<{ user_id: string; portal_id: string; role: string }>(r, 'los accesos al portal')
    .filter(a => a.portal_id === 'rrhh' && ROLES_DESIGNABLES.has(a.role))
    .map(a => a.user_id)
  const correos = new Set<string>()
  for (const trozo of trozos([...new Set(ids)])) {
    const pedidos = new Set(trozo)
    const u = await sb.from('portal_users').select('id,email,active').in('id', trozo).order('id')
    for (const f of filasDe<{ id: string; email: string | null; active: boolean }>(u, 'los usuarios')) {
      const email = normalizarEmail(f.email ?? '')
      if (pedidos.has(f.id) && f.active === true && email) correos.add(email)
    }
  }
  return correos
}

/** Las fichas ACTIVAS de la empresa con su correo y su nombre, paginando. */
async function fichasDeLaEmpresa(ambito: Ambito, empresaId: string): Promise<CandidatoDesignable[]> {
  const db = clienteConAmbito(ambito)
  const fichas = new Map<string, CandidatoDesignable>()
  for (let desde = 0; ; desde += MAX_FILAS) {
    const r = await db.tabla('employees', 'id,email,empresa_id,first_name,last_name,status')
      .eq('empresa_id', empresaId)
      .eq('status', 'active')
      .order('id')
      .range(desde, desde + MAX_FILAS - 1)
    if (r.error) falla('las personas de la empresa')
    const pagina = (r.data ?? []) as (FilaNombre & { email: string | null; status: string })[]
    for (const f of pagina) {
      const email = normalizarEmail(f.email ?? '')
      if (f.empresa_id !== empresaId || f.status !== 'active' || !email) continue
      fichas.set(f.id, { employeeId: f.id, email, empresaId, nombre: nombreDe(f) })
    }
    if (pagina.length < MAX_FILAS) break
  }
  return [...fichas.values()]
}

/**
 * A quién se puede designar en el caso (Ruling 9): ficha activa en la empresa del caso y, además,
 * receptora de esa empresa o con fila explícita admin_rrhh/analista_rrhh de RRHH (usuario activo);
 * menos quien está en conflicto (involucrado, su cadena de mando, quien reportó, quien se excusó) y
 * quien ya está designado. Por nombre. SOLO SERVIDOR: lleva correos.
 */
export async function getCandidatosDesignables(ctx: ContextoCasos, caso: FilaCaso): Promise<CandidatoDesignable[]> {
  if (!alcanzaAEmpresa(ctx.ambito, caso.empresaId)) return []
  const [receptores, conRol, fichas, aristas] = await Promise.all([
    getReceptoresPorEmpresa(ctx.ambito),
    correosConRolDesignable(),
    fichasDeLaEmpresa(ctx.ambito, caso.empresaId),
    getAristasMando(),
  ])
  comprobarOrganigrama(aristas)
  const yo = normalizarEmail(ctx.email)
  const miFicha = ctx.employeeId?.toLowerCase() ?? null
  const deReceptores = new Set((receptores.get(caso.empresaId) ?? []).map(r => r.employeeId))
  const yaDesignados = new Set(caso.hechos.designados.map(d => d.employeeId))
  // Nadie se designa a sí mismo: ni por su ficha ni por otra ficha con su mismo correo.
  const posibles = fichas.filter(f => (deReceptores.has(f.employeeId) || conRol.has(f.email))
    && !yaDesignados.has(f.employeeId) && f.employeeId !== miFicha && f.email !== yo)
  return designables(caso.hechos, posibles, aristas).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/**
 * Los `admin_rrhh` con fila EXPLÍCITA en RRHH y usuario del portal activo (Ruling 6): los candidatos a
 * respaldo de la corrida diaria. El super admin sin esa fila no está; con ella, ve 'todas' las
 * empresas, como en el guard. La ficha se busca por correo, como `miColaboradorId` en `requireCasos`.
 * Tablas del portal (no de tenant): sin ámbito. Lanza si una lectura falla. SOLO SERVIDOR: correos.
 */
export async function getAdminsRrhhExplicitos(): Promise<{ email: string; employeeId: string | null; empresas: 'todas' | string[] }[]> {
  const sb = getSupabase()
  const r = await sb.from('user_portal_access').select('user_id,portal_id,role')
    .eq('portal_id', 'rrhh').eq('role', 'admin_rrhh').order('id')
  const ids = [...new Set(filasDe<{ user_id: string; portal_id: string; role: string }>(r, 'los accesos al portal')
    .filter(a => a.portal_id === 'rrhh' && a.role === 'admin_rrhh')
    .map(a => a.user_id))]
  const usuarios = new Map<string, { email: string; superAdmin: boolean }>()
  const empresas = new Map<string, string[]>()
  for (const trozo of trozos(ids)) {
    const pedidos = new Set(trozo)
    const [u, e] = await Promise.all([
      sb.from('portal_users').select('id,email,active,is_super_admin').in('id', trozo).order('id'),
      sb.from('user_empresa_access').select('user_id,empresa_id').in('user_id', trozo).order('id'),
    ])
    for (const f of filasDe<{ id: string; email: string | null; active: boolean; is_super_admin: boolean }>(u, 'los usuarios')) {
      const email = normalizarEmail(f.email ?? '')
      if (pedidos.has(f.id) && f.active === true && email) usuarios.set(f.id, { email, superAdmin: f.is_super_admin === true })
    }
    for (const f of filasDe<{ user_id: string; empresa_id: string }>(e, 'los accesos a empresas')) {
      if (pedidos.has(f.user_id)) empresas.set(f.user_id, [...(empresas.get(f.user_id) ?? []), f.empresa_id])
    }
  }
  const fichas = await getEmployeeIdsPorEmails([...usuarios.values()].map(u => u.email))
  return [...usuarios].map(([id, u]) => ({
    email: u.email,
    employeeId: fichas.get(u.email) ?? null,
    empresas: u.superAdmin ? 'todas' as const : (empresas.get(id) ?? []),
  }))
}

/**
 * El correo de quien reportó CON NOMBRE, para avisarle al momento (Ruling 4): su ficha activa en la
 * empresa del caso y usuario del portal activo con acceso a RRHH (si no, no puede ver el aviso).
 * null si el caso es anónimo o la persona ya no cumple: al anónimo no se le avisa nunca.
 */
export async function correoDeQuienReporto(ctx: ContextoCasos, caso: FilaCaso): Promise<string | null> {
  const autor = caso.hechos.reportadoPor
  if (autor === null || !esUuid(autor)) return null
  const ficha = (await fichasActivas(ctx.ambito, [autor])).get(autor)
  return ficha && ficha.habilitado && ficha.empresaId === caso.empresaId ? ficha.email : null
}

/** Una designación nueva (el día lo pone la base). Lanza con un error propio. */
export async function designarEn(casoId: string, employeeId: string, porEmail: string): Promise<void> {
  const { error } = await getSupabase().from('rrhh_caso_designados').insert({
    caso_id: casoId, employee_id: employeeId, designado_por_email: porEmail,
  })
  if (error) throw new Error('No se pudo designar')
}

/** Quita la designación vigente de esa persona (nada se borra: día y correo de quien la quita). */
export async function quitarDesignacionEn(casoId: string, employeeId: string, porEmail: string, hoy: string): Promise<void> {
  const r = await getSupabase().from('rrhh_caso_designados')
    .update({ quitado_dia: hoy, quitado_por_email: porEmail })
    .eq('caso_id', casoId).eq('employee_id', employeeId).is('quitado_dia', null)
    .select('id')
  if (r.error || !r.data || r.data.length === 0) throw new Error('No se pudo quitar la designación')
}

/** Un mensaje de RRHH en la cronología, con su autor, por `rrhh_casos_mensaje`. */
export async function mensajeDeRrhh(
  casoId: string, tipo: 'nota_interna' | 'a_quien_reporta', texto: string, autor: string,
): Promise<void> {
  const { error } = await getSupabase().rpc('rrhh_casos_mensaje', { p_caso: casoId, p_tipo: tipo, p_texto: texto, p_autor: autor })
  if (error) throw new Error('No se pudo guardar el mensaje')
}

/**
 * Cambia el estado del caso con el estado de partida en el WHERE: si otro lo movió antes, no se
 * toca ninguna fila y lanza (nunca se reescribe una resolución ya cerrada).
 */
export async function cambiarEstadoEn(
  ctx: ContextoCasos, casoId: string, desde: EstadoCaso, cambios: Record<string, string> & { estado: EstadoCaso },
): Promise<void> {
  const error = await clienteConAmbito(ctx.ambito).escribir('rrhh_casos', casoId, cambios, 'El caso', { estado: desde })
  if (error) throw new Error('No se pudo cambiar el estado del caso')
}

/**
 * Un documento de ESE caso (path y nombre), o null. Con `quien_reporta`, uno de RRHH da null, igual
 * que uno que no existe.
 */
export async function documentoDelCaso(
  casoId: string, documentoId: string, deQuien: DeQuien,
): Promise<{ storagePath: string; nombre: string } | null> {
  if (!esUuid(documentoId)) return null
  const id = documentoId.toLowerCase()
  let q = getSupabase().from('rrhh_caso_documentos').select('id,caso_id,storage_path,nombre,subido_por')
    .eq('id', id).eq('caso_id', casoId)
  if (deQuien === 'quien_reporta') q = q.eq('subido_por', 'quien_reporta')
  const r = await q.order('id')
  const doc = filasDe<{ id: string; caso_id: string; storage_path: string; nombre: string; subido_por: string }>(r, 'el documento')
    .find(f => f.id === id && f.caso_id === casoId && (deQuien === 'todos' || f.subido_por === 'quien_reporta'))
  return doc ? { storagePath: doc.storage_path, nombre: doc.nombre } : null
}

// ════════════════════════════════════════════════════════════════════════════════
// Lo que lee y escribe QUIEN REPORTA (casos-actions.ts).
//
// Con nombre, el caso propio es el que lleva tu ficha en `reportado_por_employee_id`; anónimo, el
// que tiene el hash de tu código (y ninguna ficha). Las dos vistas son la misma: tipo, estado, el día
// del reporte y los mensajes CON quien reporta. Nunca las notas internas, nunca el autor de un
// mensaje de RRHH (sale como `de: 'rrhh'`), nunca la resolución (Ruling 15), nunca los designados.
//
// Las escrituras van por las funciones de la migración y no llevan a la sesión: el reportante anónimo
// va como `p_reportado_por = null`, y lo que responde quien reporta va sin autor. La sesión solo se
// usa para LEER (autorizar y tomar la empresa de la ficha). Si una llamada falla se lanza un error
// propio, nunca el de la base: lo atrapa la acción, que registra solo la etapa.
// ════════════════════════════════════════════════════════════════════════════════

// Los tipos de la vista de quien reporta viven en tipos.ts (los usan los componentes cliente).
export type { CasoParaReportante, MensajeParaReportante, MiCasoEnLista } from './tipos'

/** Quien reporta responde solo mientras el caso sigue abierto (Ruling 15). */
const ABIERTOS: ReadonlySet<EstadoCaso> = new Set<EstadoCaso>(['nuevo', 'en_atencion'])
const HASH = /^[0-9a-f]{64}$/

/** La empresa de la ficha de la sesión, leída con el ámbito; null sin ficha o con la ficha fuera de él. */
export async function empresaDeMiFicha(ctx: ContextoCasos): Promise<string | null> {
  if (!esUuid(ctx.employeeId)) return null
  const yo = ctx.employeeId.toLowerCase()
  const r = await clienteConAmbito(ctx.ambito).tabla('employees', 'id,empresa_id').eq('id', yo).order('id')
  const ficha = filasDe<{ id: string; empresa_id: string | null }>(r, 'tu ficha')
    .find(f => f.id === yo && !!f.empresa_id && alcanzaAEmpresa(ctx.ambito, f.empresa_id))
  return ficha?.empresa_id ?? null
}

/** Cuántas personas activas tiene la empresa: el conteo, sin traer filas. */
export async function contarActivos(ctx: ContextoCasos, empresaId: string): Promise<number> {
  if (!alcanzaAEmpresa(ctx.ambito, empresaId)) return 0
  const r = await clienteConAmbito(ctx.ambito)
    .tabla('employees', 'id', { count: 'exact', head: true })
    .eq('empresa_id', empresaId)
    .eq('status', 'active')
  if (r.error || typeof r.count !== 'number') falla('las personas de la empresa')
  return r.count
}

/**
 * De esos ids, los que son fichas de esa empresa. Por rpc (`rrhh_fichas_de_empresa`, un POST): un
 * `employees?id=in.(<involucrados>)` desde la sesión de quien reporta diría en los registros a quién
 * denunció (I2). La base ya filtra; aquí se vuelve a comprobar el id pedido, la empresa y el ámbito.
 */
export async function fichasDeEmpresa(ctx: ContextoCasos, ids: readonly string[], empresaId: string): Promise<Set<string>> {
  const validas = new Set<string>()
  const pedidos = [...new Set(ids.filter(esUuid).map(i => i.toLowerCase()))]
  if (pedidos.length === 0 || !alcanzaAEmpresa(ctx.ambito, empresaId)) return validas
  const r = await getSupabase().rpc('rrhh_fichas_de_empresa', { p_ids: pedidos, p_empresa: empresaId })
  const delPedido = new Set(pedidos)
  for (const f of filasDeRpc<{ id: string; empresa_id: string | null }>(r, 'las personas involucradas')) {
    if (delPedido.has(f.id) && f.empresa_id === empresaId) validas.add(f.id)
  }
  return validas
}

/** Las personas activas de la empresa (para elegir involucrados), por nombre. */
export async function personasDeEmpresa(ctx: ContextoCasos, empresaId: string): Promise<{ id: string; nombre: string }[]> {
  if (!alcanzaAEmpresa(ctx.ambito, empresaId)) return []
  const db = clienteConAmbito(ctx.ambito)
  const personas = new Map<string, string>()
  for (let desde = 0; ; desde += MAX_FILAS) {
    const r = await db.tabla('employees', 'id,empresa_id,first_name,last_name,status')
      .eq('empresa_id', empresaId)
      .eq('status', 'active')
      .order('id')
      .range(desde, desde + MAX_FILAS - 1)
    if (r.error) falla('las personas de la empresa')
    const pagina = (r.data ?? []) as { id: string; empresa_id: string; first_name: string | null; last_name: string | null; status: string }[]
    for (const f of pagina) {
      if (f.empresa_id !== empresaId || f.status !== 'active') continue
      personas.set(f.id, `${f.first_name ?? ''} ${f.last_name ?? ''}`.trim())
    }
    if (pagina.length < MAX_FILAS) break
  }
  return [...personas].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/**
 * La vista de quien reporta: solo los mensajes con él, en el orden de `n`, sin autores. Por rpc: el id
 * del caso no va en ninguna URL (I2).
 */
async function vistaParaReportante(fila: FilaBaseCaso): Promise<CasoParaReportante> {
  const r = await getSupabase().rpc('rrhh_caso_mensajes_para_reportante', { p_caso: fila.id })
  const mensajes = filasDeRpc<{ caso_id: string; n: number; tipo: string; texto: string; creado_dia: string }>(r, 'los mensajes')
    .filter(m => m.caso_id === fila.id && (m.tipo === 'a_quien_reporta' || m.tipo === 'de_quien_reporta'))
    .sort((a, b) => a.n - b.n)
    .map((m): MensajeParaReportante => ({
      n: m.n, de: m.tipo === 'a_quien_reporta' ? 'rrhh' : 'tu', texto: m.texto, dia: m.creado_dia,
    }))
  return {
    tipo: fila.tipo,
    estado: fila.estado,
    creadoDia: fila.creado_dia,
    mensajes,
    puedeResponder: ABIERTOS.has(fila.estado),
  }
}

/** Los casos que la sesión reportó CON NOMBRE, del más nuevo al más viejo. Los anónimos no salen. */
export async function getMisCasos(ctx: ContextoCasos): Promise<MiCasoEnLista[]> {
  if (!esUuid(ctx.employeeId)) return []
  const yo = ctx.employeeId.toLowerCase()
  const r = await clienteConAmbito(ctx.ambito).tabla('rrhh_casos', `${COLUMNAS_CASO},actualizado_dia`)
    .eq('reportado_por_employee_id', yo)
    .order('creado_dia', { ascending: false })
    .order('id')
  return filasDe<FilaBaseCaso & { actualizado_dia: string }>(r, 'tus casos')
    .filter(f => f.reportado_por_employee_id === yo && alcanzaAEmpresa(ctx.ambito, f.empresa_id))
    .sort(porDiaEId)
    .map(f => ({ id: f.id, tipo: f.tipo, estado: f.estado, creadoDia: f.creado_dia, actualizadoDia: f.actualizado_dia }))
}

/** Un caso que la sesión reportó con nombre; null si es ajeno, anónimo, inexistente o de otra empresa. */
export async function getMiCaso(ctx: ContextoCasos, id: string): Promise<CasoParaReportante | null> {
  if (!esUuid(ctx.employeeId) || !esUuid(id)) return null
  const yo = ctx.employeeId.toLowerCase()
  const casoId = id.toLowerCase()
  const r = await clienteConAmbito(ctx.ambito).tabla('rrhh_casos', COLUMNAS_CASO)
    .eq('id', casoId)
    .eq('reportado_por_employee_id', yo)
    .order('id')
  const fila = filasDe<FilaBaseCaso>(r, 'el caso')
    .find(f => f.id === casoId && f.reportado_por_employee_id === yo && alcanzaAEmpresa(ctx.ambito, f.empresa_id))
  return fila ? vistaParaReportante(fila) : null
}

/**
 * El caso ANÓNIMO de ese hash de código, en las empresas de la sesión (Ruling 12); null si no hay.
 * Recibe el hash, nunca el código: el código en claro no llega a ninguna consulta. El hash va en el
 * cuerpo de un rpc, nunca en una URL (I2); el ámbito se aplica en memoria con `alcanzaAEmpresa`.
 */
export async function casoPorCodigo(
  ctx: ContextoCasos, hash: string,
): Promise<{ id: string; caso: CasoParaReportante } | null> {
  if (!HASH.test(hash)) return null
  const r = await getSupabase().rpc('rrhh_casos_por_codigo', { p_hash: hash })
  const fila = filasDeRpc<FilaBaseCaso & { codigo_hash: string | null }>(r, 'el caso')
    .find(f => f.codigo_hash === hash && f.reportado_por_employee_id === null && alcanzaAEmpresa(ctx.ambito, f.empresa_id))
  return fila ? { id: fila.id, caso: await vistaParaReportante(fila) } : null
}

/** Los códigos fallidos de hoy con esa clave (HMAC: la fila no dice de quién es). */
export async function fallidosDeHoy(clave: string, hoy: string): Promise<number> {
  const r = await getSupabase().from('rrhh_caso_intentos').select('clave,dia,fallidos').eq('clave', clave).eq('dia', hoy)
  return filasDe<{ clave: string; dia: string; fallidos: number }>(r, 'los intentos')
    .filter(f => f.clave === clave && f.dia === hoy)
    .reduce((max, f) => Math.max(max, f.fallidos), 0)
}

/** Suma un fallido al de hoy. Lanza si no pudo: sin contar, no se dice nada del código. */
export async function sumarIntentoFallido(clave: string): Promise<void> {
  const { error } = await getSupabase().rpc('rrhh_caso_intento_fallido', { p_clave: clave })
  if (error) throw new Error('No se pudo contar el intento')
}

/** Crea el caso con sus involucrados (`rrhh_casos_crear`) y devuelve su id. */
export async function crearCasoEn(params: {
  p_empresa: string
  p_tipo: TipoCaso
  p_descripcion: string
  p_fecha_hechos: string | null
  p_reportado_por: string | null
  p_codigo_hash: string | null
  p_involucrados: ({ employee_id: string } | { nombre_libre: string })[]
}): Promise<string> {
  const { data, error } = await getSupabase().rpc('rrhh_casos_crear', params)
  if (error || !esUuid(data)) throw new Error('No se pudo crear el caso')
  return data.toLowerCase()
}

/** Lo que responde quien reporta: sin autor, por `rrhh_casos_mensaje` (marca el aviso diario). */
export async function mensajeDeQuienReporta(casoId: string, texto: string): Promise<void> {
  const { error } = await getSupabase().rpc('rrhh_casos_mensaje', {
    p_caso: casoId, p_tipo: 'de_quien_reporta', p_texto: texto, p_autor: null,
  })
  if (error) throw new Error('No se pudo guardar el mensaje')
}

