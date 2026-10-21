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

