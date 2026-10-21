import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { getAristasMando } from '@/lib/rrhh/guard'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { esUuid } from '@/lib/rrhh/tramites/guard-tramites'
import type { AristaMando } from '@/lib/rrhh/types'
import { quienMira, type ContextoCasos } from './guard-casos'
import { semanaDe, type AccionRastro, type EstadoCaso, type TipoCaso } from './tipos'
import { puede, relacionCon, type DesignadoVigente, type HechosCaso, type Persona, type Relacion } from './visibilidad'

/**
 * Las lecturas de Casos que alimentan al guard: los hechos de cada caso, los receptores por empresa
 * y el organigrama. Quién ve qué lo decide `relacionCon` (visibilidad.ts) con esto.
 *
 * ── Doble cerrojo (molde de Trámites) ──
 * `rrhh_casos`, `rrhh_caso_receptores` y `employees` se leen SOLO con `clienteConAmbito`, y cada fila
 * se vuelve a comprobar con `alcanzaAEmpresa`. Las hijas (involucrados, designados, accesos) no tienen
 * `empresa_id`: se piden por ids de casos ya leídos así, por trozos de `TROZO_IDS`, y se vuelven a
 * filtrar por esos ids.
 *
 * ── Lo que NO se lee ──
 * Ni `descripcion`, ni `resolucion`, ni `codigo_hash`: el guard no los necesita y una fila que no los
 * trae no los puede filtrar a ningún lado. El contenido lo leen las vistas, después de la relación.
 * (La única excepción es `casoPorCodigo`, que trae `codigo_hash` para volver a comparar en memoria el
 * hash que buscó, y no lo devuelve.)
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

/** Las filas de una respuesta, o lanza si falló o si llegó al `max_rows`. */
function filasDe<T>(r: Respuesta, que: string): T[] {
  if (r.error) falla(que)
  const filas = (r.data ?? []) as T[]
  if (filas.length >= MAX_FILAS) falla(`${que}: pasan de ${MAX_FILAS} y quedarían incompletos`)
  return filas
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

/** De esos correos, los de usuarios del portal ACTIVOS que pueden entrar a RRHH. */
async function correosConAccesoARrhh(correos: readonly string[]): Promise<Set<string>> {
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
export async function getEntorno(ctx: ContextoCasos, ids?: readonly string[]): Promise<{
  casos: FilaCaso[]; receptores: Map<string, Persona[]>; aristas: AristaMando[]
}> {
  const [casos, receptores, aristas] = await Promise.all([
    leerCasos(ctx.ambito, ids),
    getReceptoresPorEmpresa(ctx.ambito),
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
  /** employee_id de los designados vigentes y activos. */
  designados: string[]
}

export function filaMinima(caso: FilaCaso, relacion: Relacion): FilaMinima | null {
  if (!puede(relacion, 'ver_fila')) return null
  return {
    id: caso.id,
    tipo: caso.tipo,
    semana: semanaDe(caso.creadoDia),
    conNombre: caso.conNombre,
    estado: caso.estado,
    designados: caso.hechos.designados.filter(d => d.activo).map(d => d.employeeId),
  }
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

export interface MensajeParaReportante { n: number; de: 'rrhh' | 'tu'; texto: string; dia: string }
export interface CasoParaReportante {
  tipo: TipoCaso
  estado: EstadoCaso
  creadoDia: string
  mensajes: MensajeParaReportante[]
  puedeResponder: boolean
}
export interface MiCasoEnLista { id: string; tipo: TipoCaso; estado: EstadoCaso; creadoDia: string; actualizadoDia: string }

/** Quien reporta responde solo mientras el caso sigue abierto (Ruling 15). */
const ABIERTOS: ReadonlySet<EstadoCaso> = new Set<EstadoCaso>(['nuevo', 'en_atencion'])
const COLUMNAS_POR_CODIGO = `${COLUMNAS_CASO},codigo_hash`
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

/** De esos ids, los que son fichas de esa empresa. */
export async function fichasDeEmpresa(ctx: ContextoCasos, ids: readonly string[], empresaId: string): Promise<Set<string>> {
  const validas = new Set<string>()
  const db = clienteConAmbito(ctx.ambito)
  for (const trozo of trozos([...new Set(ids.filter(esUuid).map(i => i.toLowerCase()))])) {
    const delTrozo = new Set(trozo)
    const r = await db.tabla('employees', 'id,empresa_id').in('id', trozo).order('id')
    for (const f of filasDe<{ id: string; empresa_id: string | null }>(r, 'las personas involucradas')) {
      if (delTrozo.has(f.id) && f.empresa_id === empresaId && alcanzaAEmpresa(ctx.ambito, empresaId)) validas.add(f.id)
    }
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

/** La vista de quien reporta: solo los mensajes con él, en el orden de `n`, sin autores. */
async function vistaParaReportante(fila: FilaBaseCaso): Promise<CasoParaReportante> {
  const r = await getSupabase().from('rrhh_caso_mensajes')
    .select('caso_id,n,tipo,texto,creado_dia')
    .eq('caso_id', fila.id)
    .in('tipo', ['a_quien_reporta', 'de_quien_reporta'])
    .order('n')
  const mensajes = filasDe<{ caso_id: string; n: number; tipo: string; texto: string; creado_dia: string }>(r, 'los mensajes')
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
 * Recibe el hash, nunca el código: el código en claro no llega a ninguna consulta.
 */
export async function casoPorCodigo(
  ctx: ContextoCasos, hash: string,
): Promise<{ id: string; caso: CasoParaReportante } | null> {
  if (!HASH.test(hash)) return null
  const r = await clienteConAmbito(ctx.ambito).tabla('rrhh_casos', COLUMNAS_POR_CODIGO).eq('codigo_hash', hash).order('id')
  const fila = filasDe<FilaBaseCaso & { codigo_hash: string | null }>(r, 'el caso')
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

