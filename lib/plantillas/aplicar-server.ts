import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { empresaParaEscribir, motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { emitir, liberarPendientes, YA_HAY_PENDIENTE, type Contexto } from '@/lib/firma/emision'
import {
  armarBloques, fechaCorta, fechaHoraCorta, type DatosHoja,
} from '@/lib/firma/hoja-equipos'
import { renderizarHoja } from '@/lib/firma/hoja-equipos-pdf'
import { BUCKET_FIRMAS, urlBaseFirma } from '@/lib/firma/server'
import { estadoEfectivo, type EstadoSolicitud } from '@/lib/firma/solicitud'
import { alcanzaA, aplicarAlcance } from '@/lib/rrhh/alcance'
import { validarCorreoPersonal } from '@/lib/rrhh/correo-personal'
import type { ContextoRrhh } from '@/lib/rrhh/guard'
import { getSupabase } from '@/lib/supabase/server'
import { TABLA_PLANTILLAS } from './server'
import { esDeSistema, MAX_PERSONAS_POR_PEDIDO, validarTexto } from './texto'

// Aplicar una plantilla (de texto libre o PDF subido) a las personas elegidas: por cada una, arma o
// reutiliza el PDF, y emite la solicitud de firma a su correo personal (spec 2026-12-09-plantillas-
// aplicar-firmas). Sin 'use server' a propósito: recibe el contexto (ámbito, alcance) como parámetro y,
// expuesta como acción, el cliente lo elegiría. La llaman las acciones de Plantillas.
//
// NUNCA lanza por persona: cada fallo se vuelve el `estado` de esa persona y se sigue con la
// siguiente. El índice único de pendientes se clava en (persona, tarea o ruta del PDF); como el PDF
// de un texto libre tiene una ruta nueva en cada subida, NO deduplica: por eso hay un control explícito
// de «ya hay una pendiente con ese nombre» antes de subir nada.

export { MAX_PERSONAS_POR_PEDIDO }

export type OrigenAplicar = { tipo: 'texto'; codigo: string } | { tipo: 'pdf'; plantillaId: string }
export type EstadoAplicado = 'solicitado' | 'ya_existia' | 'sin_correo' | 'no_enviado' | 'fuera_de_alcance' | 'error'
export interface ResultadoPersona { employeeId: string; nombre: string; estado: EstadoAplicado; mensaje?: string }
export interface PersonaAplicable { id: string; nombre: string; tieneCorreoPersonal: boolean }

const FUERA = 'Esa persona está fuera de tu alcance o de tu empresa'
const ERROR_GENERICO = 'No se pudo pedir la firma. Vuelve a intentarlo.'
const ORIGEN = 'Recursos Humanos'

interface FilaPersona {
  empresa_id: string | null
  status?: string | null
  first_name: string | null
  last_name: string | null
  email: string | null
  correo_personal: string | null
}

const nombreDe = (p: { first_name: string | null; last_name: string | null }) =>
  `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()

/** Las personas a las que se puede pedir una firma: activas, del alcance, dentro del ámbito. */
export async function getPersonasAplicables(
  ctx: Pick<ContextoRrhh, 'ambito' | 'alcance'>,
): Promise<{ ok: true; personas: PersonaAplicable[] } | { ok: false; error: string }> {
  try {
    const q = clienteConAmbito(ctx.ambito)
      .tabla('employees', 'id,first_name,last_name,email,correo_personal')
      .eq('status', 'active')
    const { data, error } = await aplicarAlcance(q, ctx.alcance)
    if (error) return { ok: false, error: `No se pudo leer a las personas: ${error.message}` }
    const personas = ((data ?? []) as (FilaPersona & { id: string })[])
      .filter(f => alcanzaA(ctx.alcance, f.id))
      .map((f): PersonaAplicable => ({
        id: f.id,
        nombre: nombreDe(f) || (f.email ?? ''),
        tieneCorreoPersonal: validarCorreoPersonal(f.correo_personal ?? '', f.email ?? '').ok,
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    return { ok: true, personas }
  } catch (e) {
    return { ok: false, error: `No se pudo leer a las personas: ${e instanceof Error ? e.message : 'error desconocido'}` }
  }
}

/** Lo que se aplica, resuelto UNA vez: o el texto a renderizar, o el PDF ya subido. */
type Plantilla =
  | { tipo: 'texto'; nombre: string; texto: string; version: number }
  | { tipo: 'pdf'; nombre: string; path: string; sha256: string; version: number }

type PlantillaTexto = Extract<Plantilla, { tipo: 'texto' }>

/**
 * La versión ACTIVA de una plantilla de texto LIBRE en la empresa, validada. `falta` distingue «no hay
 * ninguna activa con ese código en la empresa» de los demás fallos (quien llama elige su mensaje).
 */
async function resolverTexto(
  db: ClienteConAmbito, empresaId: string, codigoPedido: unknown,
): Promise<{ ok: true; plantilla: PlantillaTexto } | { ok: false; error: string; falta?: true }> {
  const codigo = typeof codigoPedido === 'string' ? codigoPedido : ''
  if (!codigo.startsWith('libre_') || esDeSistema(codigo)) {
    return { ok: false, error: 'Esa plantilla no se puede aplicar a personas' }
  }
  const { data, error } = await db.tabla(TABLA_PLANTILLAS, 'version,titulo,texto')
    .eq('empresa_id', empresaId).eq('codigo', codigo).eq('activa', true).maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la plantilla: ${error.message}` }
  const f = data as { version: number; titulo: string; texto: string } | null
  if (!f) return { ok: false, error: 'Esa plantilla no existe en esta empresa', falta: true }
  const errores = validarTexto(codigo, f.titulo, f.texto)
  if (errores.length) return { ok: false, error: errores.join('. ') }
  return { ok: true, plantilla: { tipo: 'texto', nombre: f.titulo.trim(), texto: f.texto, version: f.version } }
}

/**
 * Renderiza el texto para UNA persona y lo sube a `plantillas-aplicadas/<empresa>/<uuid>.pdf` (ruta
 * nueva en cada llamada). La comparten «Aplicar a personas» y las tareas de proceso de texto, para que
 * el PDF salga igual por los dos caminos. Un fallo de render LANZA (cada llamador lo maneja como ya lo
 * hacía); un fallo de subida vuelve como error. Si devuelve `ok`, el objeto existe en el bucket y es
 * de quien llama borrarlo si después algo falla.
 */
async function renderizarYSubir(
  ctx: Pick<ContextoRrhh, 'email'>,
  empresaId: string,
  empresaNombre: string,
  encargado: string,
  plantilla: { nombre: string; texto: string },
  persona: { first_name: string | null; last_name: string | null },
): Promise<{ ok: true; path: string; sha256: string } | { ok: false; error: string }> {
  const ahora = new Date()
  const datos: DatosHoja = {
    fecha: fechaCorta(ahora),
    personaNombre: nombreDe(persona),
    empresaNombre,
    encargadoNombre: encargado || ctx.email,
    emitidoPor: ctx.email,
    emitidoEl: fechaHoraCorta(ahora),
    equipos: [],
  }
  const bytes = await renderizarHoja({
    titulo: plantilla.nombre,
    bloques: armarBloques(plantilla.texto, datos, { equipos: 'prohibido' }),
    datos,
  })
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const path = `plantillas-aplicadas/${empresaId}/${randomUUID()}.pdf`
  const subida = await getSupabase().storage.from(BUCKET_FIRMAS)
    .upload(path, bytes, { contentType: 'application/pdf', upsert: false })
  if (subida.error) return { ok: false, error: `No se pudo guardar el PDF: ${subida.error.message}` }
  return { ok: true, path, sha256 }
}

/** El nombre de la empresa y el del encargado (quien pide), como los arma «Aplicar a personas». */
async function empresaYEncargado(
  ctx: Pick<ContextoRrhh, 'email'>, db: ClienteConAmbito, empresaId: string,
): Promise<{ ok: true; empresaNombre: string; encargado: string } | { ok: false; error: string }> {
  const le = await getSupabase().from('rrhh_empresas').select('nombre').eq('id', empresaId).maybeSingle()
  if (le.error) return { ok: false, error: `No se pudo leer la empresa: ${le.error.message}` }
  const empresaNombre = ((le.data as { nombre: string } | null)?.nombre ?? '').trim()
  if (!empresaNombre) return { ok: false, error: 'No se encontró la empresa' }
  const lenc = await db.tabla('employees', 'first_name,last_name').eq('email', ctx.email).limit(1)
  const encargado = !lenc.error && lenc.data?.[0] ? nombreDe(lenc.data[0] as FilaPersona) : ''
  return { ok: true, empresaNombre, encargado }
}

export type PdfDeTexto =
  | { ok: true; nombre: string; version: number; path: string; sha256: string }
  | { ok: false; error: string }

/**
 * Título de cualquier copia (versión o empresa del ámbito) con ese código, la más nueva primero, solo
 * para el mensaje de «falta». Lee SOLO `titulo` (nunca el texto). Nunca lanza: sin copia o con fallo
 * devuelve el código.
 */
async function tituloDeCodigo(db: ClienteConAmbito, codigo: string): Promise<string> {
  try {
    const { data, error } = await db.tabla(TABLA_PLANTILLAS, 'titulo')
      .eq('codigo', codigo).order('version', { ascending: false }).limit(1)
    if (error) return codigo
    const titulo = (data as { titulo?: unknown }[] | null)?.[0]?.titulo
    return typeof titulo === 'string' && titulo.trim() ? titulo.trim() : codigo
  } catch {
    return codigo
  }
}

/**
 * El PDF de una plantilla de texto LIBRE para UNA persona, con la versión ACTIVA de ese código en
 * `empresaId` (la de la persona): lo arma, lo sube y devuelve la copia que se congela en la solicitud.
 * Para las tareas de firma de un proceso (spec 2026-12-10-plantillas-tareas-texto). NO emite ni toca
 * solicitudes. NUNCA lanza. Con `ok`, el PDF ya está en el bucket: si quien llama no llega a crear la
 * solicitud, tiene que borrarlo.
 */
export async function generarPdfDeTexto(
  ctx: ContextoRrhh,
  empresaId: string,
  codigo: string,
  persona: { first_name: string | null; last_name: string | null },
): Promise<PdfDeTexto> {
  try {
    const db = clienteConAmbito(ctx.ambito)
    const rt = await resolverTexto(db, empresaId, codigo)
    if (!rt.ok) {
      return {
        ok: false,
        error: rt.falta
          ? `No hay una plantilla de texto «${await tituloDeCodigo(db, codigo)}» activa en esta empresa`
          : rt.error,
      }
    }
    const ee = await empresaYEncargado(ctx, db, empresaId)
    if (!ee.ok) return ee
    const subido = await renderizarYSubir(ctx, empresaId, ee.empresaNombre, ee.encargado, rt.plantilla, persona)
    if (!subido.ok) return subido
    return { ok: true, nombre: rt.plantilla.nombre, version: rt.plantilla.version, path: subido.path, sha256: subido.sha256 }
  } catch (e) {
    console.error('[plantillas] generar PDF de texto:', e instanceof Error ? e.message : e)
    return { ok: false, error: 'No se pudo generar el documento. Vuelve a intentarlo.' }
  }
}

async function resolverPlantilla(
  db: ClienteConAmbito, empresaId: string, origen: OrigenAplicar,
): Promise<{ ok: true; plantilla: Plantilla } | { ok: false; error: string }> {
  if (origen.tipo === 'texto') {
    const r = await resolverTexto(db, empresaId, origen.codigo)
    return r.ok ? r : { ok: false, error: r.error }
  }
  if (origen.tipo === 'pdf' && typeof origen.plantillaId === 'string' && origen.plantillaId) {
    const { data, error } = await db.tabla('rrhh_plantillas_firma', 'id,nombre,storage_path,sha256,version,activa')
      .eq('id', origen.plantillaId).eq('empresa_id', empresaId).maybeSingle()
    if (error) return { ok: false, error: `No se pudo leer la plantilla: ${error.message}` }
    const f = data as { nombre: string; storage_path: string; sha256: string; version: number; activa: boolean } | null
    if (!f) return { ok: false, error: 'Esa plantilla no existe o está fuera de tu ámbito' }
    if (!f.activa) {
      return { ok: false, error: 'Esa plantilla ya fue reemplazada por una versión nueva: usa la versión vigente' }
    }
    return { ok: true, plantilla: { tipo: 'pdf', nombre: f.nombre, path: f.storage_path, sha256: f.sha256, version: f.version } }
  }
  return { ok: false, error: 'Falta indicar qué plantilla aplicar' }
}

/**
 * ¿Ya hay una solicitud pendiente VIGENTE de este documento (mismo nombre, sin tarea) para la persona?
 * Las pendientes vencidas por fecha se marcan `vencida` para no bloquear el índice único.
 */
async function yaTienePendiente(db: ClienteConAmbito, employeeId: string, nombre: string): Promise<boolean> {
  const { data, error } = await db
    .tabla('rrhh_solicitudes_firma', 'id,estado,caduca_el')
    .eq('employee_id', employeeId)
    .eq('estado', 'pendiente')
    .is('proceso_tarea_id', null)
    .eq('plantilla_nombre', nombre)
  if (error) throw new Error(`No se pudieron leer las solicitudes anteriores: ${error.message}`)
  const ahora = new Date()
  const vencidas: string[] = []
  for (const p of (data ?? []) as { id: string; estado: EstadoSolicitud; caduca_el: string }[]) {
    if (estadoEfectivo(p, ahora) === 'pendiente') return true
    vencidas.push(p.id)
  }
  for (const id of vencidas) {
    const fallo = await db.escribir(
      'rrhh_solicitudes_firma', id, { estado: 'vencida' }, 'Esa solicitud', { estado: 'pendiente' },
    )
    if (fallo) throw new Error(`No se pudo cerrar la solicitud vencida: ${fallo}`)
  }
  return false
}

export async function aplicarAPersonas(
  ctx: ContextoRrhh,
  origen: OrigenAplicar,
  employeeIds: string[],
): Promise<{ ok: true; resultados: ResultadoPersona[] } | { ok: false; error: string }> {
  try {
    const ids = [...new Set((Array.isArray(employeeIds) ? employeeIds : [])
      .filter((i): i is string => typeof i === 'string' && i.trim() !== ''))]
    if (ids.length === 0) return { ok: false, error: 'Elige al menos una persona' }
    if (ids.length > MAX_PERSONAS_POR_PEDIDO) {
      return { ok: false, error: `Puedes pedir la firma a un máximo de ${MAX_PERSONAS_POR_PEDIDO} personas a la vez` }
    }
    const motivo = motivoSinEmpresaActiva(ctx.ambito)
    if (motivo) return { ok: false, error: motivo }
    const base = urlBaseFirma()
    if (!base.ok) return { ok: false, error: base.error }

    const db = clienteConAmbito(ctx.ambito)

    // La empresa donde se pide: la del ámbito (una sola, ya comprobado arriba).
    const empresaId = empresaParaEscribir(ctx.ambito)

    const rp = await resolverPlantilla(db, empresaId, origen)
    if (!rp.ok) return rp
    const plantilla = rp.plantilla

    const ee = await empresaYEncargado(ctx, db, empresaId)
    if (!ee.ok) return ee
    const { empresaNombre, encargado } = ee

    const resultados: ResultadoPersona[] = []
    for (const id of ids) {
      resultados.push(await aplicarA(ctx, db, base.base, empresaId, empresaNombre, encargado, plantilla, id))
    }
    return { ok: true, resultados }
  } catch (e) {
    console.error('[plantillas] aplicar:', e instanceof Error ? e.message : e)
    return { ok: false, error: ERROR_GENERICO }
  }
}

/** Una persona. Nunca lanza: todo fallo es su estado. */
async function aplicarA(
  ctx: ContextoRrhh,
  db: ClienteConAmbito,
  base: string,
  empresaId: string,
  empresaNombre: string,
  encargado: string,
  plantilla: Plantilla,
  employeeId: string,
): Promise<ResultadoPersona> {
  let nombre = ''
  let subido: string | null = null
  const descartar = async () => {
    if (!subido) return
    const path = subido
    subido = null
    try {
      const { error } = await getSupabase().storage.from(BUCKET_FIRMAS).remove([path])
      if (error) console.error('[plantillas] aplicar: PDF huérfano sin borrar:', error.message)
    } catch (e) {
      console.error('[plantillas] aplicar: PDF huérfano sin borrar:', e instanceof Error ? e.message : e)
    }
  }
  const res = (estado: EstadoAplicado, mensaje?: string): ResultadoPersona =>
    ({ employeeId, nombre, estado, ...(mensaje ? { mensaje } : {}) })

  try {
    if (!alcanzaA(ctx.alcance, employeeId)) return res('fuera_de_alcance', FUERA)
    const lp = await db
      .tabla('employees', 'empresa_id,status,first_name,last_name,email,correo_personal')
      .eq('id', employeeId)
      .maybeSingle()
    if (lp.error) return res('error', `No se pudo leer a la persona: ${lp.error.message}`)
    const persona = lp.data as FilaPersona | null
    if (!persona || persona.empresa_id !== empresaId || persona.status !== 'active') return res('fuera_de_alcance', FUERA)
    nombre = nombreDe(persona) || (persona.email ?? '')

    const correo = validarCorreoPersonal(persona.correo_personal ?? '', persona.email ?? '')
    if (!correo.ok) return res('sin_correo', correo.error)

    if (await yaTienePendiente(db, employeeId, plantilla.nombre)) {
      return res('ya_existia', 'Ya hay una solicitud pendiente de ese documento para esa persona')
    }

    let path: string
    let sha256: string
    if (plantilla.tipo === 'texto') {
      const generado = await renderizarYSubir(ctx, empresaId, empresaNombre, encargado, plantilla, persona)
      if (!generado.ok) return res('error', generado.error)
      path = generado.path
      subido = path
      sha256 = generado.sha256
    } else {
      path = plantilla.path
      sha256 = plantilla.sha256
      const libre = await liberarPendientes(db, employeeId, path, null)
      if (!libre.ok) {
        return libre.error === YA_HAY_PENDIENTE
          ? res('ya_existia', 'Ya hay una solicitud pendiente de ese documento para esa persona')
          : res('error', libre.error)
      }
    }

    // Desde acá la solicitud puede existir y apuntar al PDF: una excepción ya no debe borrarlo.
    const aBorrar = subido
    subido = null
    const r = await emitir(
      ctx as Contexto, empresaId, employeeId, { correo: correo.correo, nombre: persona.first_name ?? '' },
      { nombre: plantilla.nombre, path, sha256, version: plantilla.version },
      null, base, false, ORIGEN,
    )
    const solicitudId = r.ok ? r.id : r.solicitudId
    if (!solicitudId) {
      subido = aBorrar
      await descartar()
      if (!r.ok && r.error === YA_HAY_PENDIENTE) {
        return res('ya_existia', 'Ya hay una solicitud pendiente de ese documento para esa persona')
      }
      return res('error', r.ok ? ERROR_GENERICO : r.error)
    }
    if (r.ok) return res('solicitado')
    console.error('[plantillas] aplicar: la solicitud se creó pero el correo no salió')
    return res('no_enviado', 'La solicitud se creó, pero no se pudo enviar el correo. Puedes reenviarla desde Firmas.')
  } catch (e) {
    console.error('[plantillas] aplicar a una persona:', e instanceof Error ? e.message : e)
    await descartar()
    return res('error', ERROR_GENERICO)
  }
}
