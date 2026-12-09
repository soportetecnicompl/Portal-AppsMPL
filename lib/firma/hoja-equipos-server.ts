import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { emitir, liberarPendientes, YA_HAY_PENDIENTE, type Contexto } from './emision'
import {
  armarBloques, ErrorHoja, fechaCorta, fechaHoraCorta, nombreSolicitud,
  type Condicion, type DatosHoja, type EquipoHoja, type TipoEquipo,
} from './hoja-equipos'
import { renderizarHoja } from './hoja-equipos-pdf'
import { BUCKET_FIRMAS, urlBaseFirma } from './server'
import { CORREO_VALIDO, estadoEfectivo, type EstadoSolicitud } from './solicitud'

// Orquestación de la hoja de responsabilidad de equipos (spec 2026-12-04-descargos-equipo, §5.5-5.10):
// lee persona, equipos y plantilla, arma y sube el PDF, emite la solicitud de firma y vincula los
// equipos que cubre. Sin 'use server' a propósito: recibe el contexto (ámbito, correo) como
// parámetro, y expuesta como acción el cliente lo elegiría. La llaman las acciones del IT Manager.
//
// NUNCA lanza: la hoja es «mejor esfuerzo» sobre una asignación que ya ocurrió. Todo fallo se
// devuelve como estado con un mensaje en español y se registra con console.error.

export type EstadoHoja = 'solicitado' | 'sin_correo' | 'no_enviado' | 'ya_existia' | 'no_aplica' | 'error'
export interface RespuestaHoja { estado: EstadoHoja; mensaje?: string; solicitudId?: string }

const CODIGO_PLANTILLA = 'hoja_responsabilidad_equipos'
const ORIGEN = 'Tecnología (IT)'
const ERROR_GENERICO = 'No se pudo pedir la hoja de responsabilidad. Vuelve a intentarlo.'

const TIPOS: readonly TipoEquipo[] = ['laptop', 'desktop', 'monitor', 'phone', 'accessory', 'other']
const CONDICIONES: readonly Condicion[] = ['nueva', 'buena', 'usada', 'reacondicionada']

interface FilaPersona {
  id: string
  empresa_id: string | null
  first_name: string | null
  last_name: string | null
  email: string | null
}

interface FilaEquipo {
  id: string
  empresa_id: string
  type: string
  brand: string | null
  model: string | null
  serie: string | null
  it_tag: string | null
  condicion: string | null
  assigned_to_id: string | null
  assigned_date: string | null
  parent_id: string | null
  status: string
}

const COLUMNAS_EQUIPO =
  'id,empresa_id,type,brand,model,serie,it_tag,condicion,assigned_to_id,assigned_date,parent_id,status'

const error = (mensaje: string): RespuestaHoja => ({ estado: 'error', mensaje })
const nombreDe = (p: { first_name: string | null; last_name: string | null }) =>
  `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()

/** «Marca Modelo» de un accesorio; sin los dos, su tipo. */
function textoAccesorio(a: FilaEquipo): string {
  return [a.brand ?? '', a.model ?? ''].map(s => s.trim()).filter(Boolean).join(' ') || 'Accesorio'
}

function aEquipoHoja(a: FilaEquipo, hijos: FilaEquipo[]): EquipoHoja {
  return {
    tipo: (TIPOS as readonly string[]).includes(a.type) ? (a.type as TipoEquipo) : 'other',
    marca: a.brand ?? '',
    modelo: a.model ?? '',
    serie: a.serie ?? '',
    etiquetaIt: a.it_tag ?? '',
    condicion: a.condicion && (CONDICIONES as readonly string[]).includes(a.condicion) ? (a.condicion as Condicion) : null,
    asignadoEl: a.assigned_date ? a.assigned_date.slice(0, 10) : null,
    accesorios: hijos.map(textoAccesorio),
  }
}

/** Equipos de la persona, de SU empresa, no retirados. Doble cerrojo: en la consulta y en memoria. */
function esDeLaPersona(a: FilaEquipo, employeeId: string, empresaId: string): boolean {
  return a.assigned_to_id === employeeId && a.status !== 'retired' && a.empresa_id === empresaId
}

/**
 * Las solicitudes de ESTA persona que cubren cada equipo, con su estado EFECTIVO (una pendiente
 * pasada de fecha sale `vencida`). Lee por el ámbito. Solo cuentan las de la persona actual: un
 * equipo firmado por Ana y reasignado a Bruno no tiene hoja de Bruno (la clave es equipo + titular).
 */
async function coberturas(
  db: ClienteConAmbito,
  assetIds: string[],
  employeeId: string,
): Promise<Map<string, { id: string; estado: EstadoSolicitud }[]>> {
  const mapa = new Map<string, { id: string; estado: EstadoSolicitud }[]>()
  if (assetIds.length === 0) return mapa
  const v = await db.tabla('rrhh_solicitud_equipos', 'solicitud_id,asset_id').in('asset_id', assetIds)
  if (v.error) throw new Error(`No se pudieron leer las hojas de los equipos: ${v.error.message}`)
  const vinculos = (v.data ?? []) as { solicitud_id: string; asset_id: string }[]
  const ids = [...new Set(vinculos.map(x => x.solicitud_id))]
  if (ids.length === 0) return mapa
  const s = await db.tabla('rrhh_solicitudes_firma', 'id,estado,caduca_el').in('id', ids).eq('employee_id', employeeId)
  if (s.error) throw new Error(`No se pudieron leer las solicitudes de los equipos: ${s.error.message}`)
  const ahora = new Date()
  const estados = new Map(
    ((s.data ?? []) as { id: string; estado: EstadoSolicitud; caduca_el: string }[])
      .map(f => [f.id, estadoEfectivo(f, ahora)] as const),
  )
  for (const x of vinculos) {
    const estado = estados.get(x.solicitud_id)
    if (!estado) continue
    const lista = mapa.get(x.asset_id) ?? []
    lista.push({ id: x.solicitud_id, estado })
    mapa.set(x.asset_id, lista)
  }
  return mapa
}

/**
 * Las solicitudes `pendiente` de OTRAS personas que cubren alguno de estos equipos: hojas viejas de
 * un titular anterior que ya no corresponden. Las firmadas no se tocan (nunca se piden aquí).
 */
async function pendientesDeOtros(db: ClienteConAmbito, assetIds: string[], employeeId: string): Promise<string[]> {
  if (assetIds.length === 0) return []
  const v = await db.tabla('rrhh_solicitud_equipos', 'solicitud_id').in('asset_id', assetIds)
  if (v.error) throw new Error(`No se pudieron leer las hojas de los equipos: ${v.error.message}`)
  const ids = [...new Set(((v.data ?? []) as { solicitud_id: string }[]).map(x => x.solicitud_id))]
  if (ids.length === 0) return []
  const s = await db.tabla('rrhh_solicitudes_firma', 'id,employee_id').in('id', ids).eq('estado', 'pendiente').neq('employee_id', employeeId)
  if (s.error) throw new Error(`No se pudieron leer las solicitudes de otros titulares: ${s.error.message}`)
  return ((s.data ?? []) as { id: string }[]).map(f => f.id)
}

/**
 * Pasa a `anulada` las solicitudes dadas que sigan `pendiente` (acotado en el WHERE: si alguien
 * firmó entre la lectura y la escritura, no se pisa). Devuelve el primer error, o null.
 */
async function anularPendientes(db: ClienteConAmbito, solicitudIds: string[]): Promise<string | null> {
  if (solicitudIds.length === 0) return null
  const { data, error: e } = await db
    .tabla('rrhh_solicitudes_firma', 'id,estado')
    .in('id', solicitudIds)
    .eq('estado', 'pendiente')
  if (e) return `No se pudieron leer las solicitudes pendientes: ${e.message}`
  let primero: string | null = null
  for (const s of (data ?? []) as { id: string }[]) {
    const fallo = await db.escribir(
      'rrhh_solicitudes_firma', s.id, { estado: 'anulada' }, 'Esa solicitud', { estado: 'pendiente' },
    )
    if (fallo) {
      console.error('[firma] hoja de equipos: no se pudo anular una solicitud pendiente:', fallo)
      primero ??= fallo
    }
  }
  return primero
}

/**
 * Pide la firma de la hoja de responsabilidad de unos equipos de una persona. Ver el encabezado y
 * la spec §5.5-5.10. `reenviar`: anula antes las pendientes vigentes que cubren esos equipos.
 */
export async function solicitarHojaEquipos(
  ctx: Contexto,
  employeeId: string,
  assetIds: string[],
  opciones: { reenviar?: boolean } = {},
): Promise<RespuestaHoja> {
  // Entre la subida del PDF y la creación de la solicitud, `descartar` borra el PDF: una excepción
  // en ese tramo no deja un huérfano en Storage.
  const limpieza: Limpieza = { descartar: null }
  try {
    return await solicitar(ctx, employeeId, assetIds, opciones.reenviar === true, limpieza)
  } catch (e) {
    console.error('[firma] hoja de equipos:', e instanceof Error ? e.message : e)
    if (limpieza.descartar) await limpieza.descartar()
    return error(ERROR_GENERICO)
  }
}

interface Limpieza { descartar: (() => Promise<void>) | null }

async function solicitar(
  ctx: Contexto,
  employeeId: string,
  assetIdsCrudos: string[],
  reenviar: boolean,
  limpieza: Limpieza,
): Promise<RespuestaHoja> {
  const pedidos = [...new Set((assetIdsCrudos ?? []).filter(i => typeof i === 'string' && i.trim()))]
  if (pedidos.length === 0) return { estado: 'no_aplica' }
  const db = clienteConAmbito(ctx.ambito)
  const sb = getSupabase()

  // ── La persona, por el ámbito ──
  const lp = await db.tabla('employees', 'id,empresa_id,first_name,last_name,email').eq('id', employeeId).maybeSingle()
  if (lp.error) return error(`No se pudo leer a la persona: ${lp.error.message}`)
  const persona = lp.data as FilaPersona | null
  if (!persona?.empresa_id) return error('Esa persona no existe o está fuera de tu ámbito')
  const empresaId = persona.empresa_id

  // ── Los equipos pedidos y sus accesorios: de la persona, de su empresa, no retirados ──
  const leerEquipos = async (ids: string[], columna: 'id' | 'parent_id'): Promise<FilaEquipo[]> => {
    if (ids.length === 0) return []
    const r = await db.tabla('assets', COLUMNAS_EQUIPO)
      .in(columna, ids).eq('assigned_to_id', employeeId).neq('status', 'retired').eq('empresa_id', empresaId)
    if (r.error) throw new Error(`No se pudieron leer los equipos: ${r.error.message}`)
    return ((r.data ?? []) as FilaEquipo[]).filter(a => esDeLaPersona(a, employeeId, empresaId))
  }
  const idsDe = (filas: FilaEquipo[]) => [...new Set(filas.map(a => a.id))]

  let validos = await leerEquipos(pedidos, 'id')
  if (validos.length === 0) return { estado: 'no_aplica' }
  let hijos = await leerEquipos(idsDe(validos), 'parent_id')
  // La cobertura se mira sobre los equipos Y sus accesorios: un accesorio también es un equipo
  // con una sola solicitud viva (si ya tiene la suya, no se vuelve a vincular en otra).
  let cob = await coberturas(db, idsDe([...validos, ...hijos]), employeeId)
  const vivas = (id: string) => (cob.get(id) ?? []).filter(s => s.estado === 'pendiente' || s.estado === 'firmada')

  // Con `reenviar`, las pendientes vigentes que cubren lo pedido (o sus accesorios) se anulan ENTERAS.
  // Sus otros equipos que siguen con la persona entran en la hoja nueva: si no, quedarían sin hoja viva.
  const reemplazadas = new Set<string>()
  if (reenviar) {
    for (const a of [...validos, ...hijos]) {
      for (const s of vivas(a.id)) if (s.estado === 'pendiente') reemplazadas.add(s.id)
    }
    if (reemplazadas.size > 0) {
      const v = await db.tabla('rrhh_solicitud_equipos', 'asset_id').in('solicitud_id', [...reemplazadas])
      if (v.error) throw new Error(`No se pudieron leer los equipos de las hojas a reemplazar: ${v.error.message}`)
      const conocidos = new Set(idsDe(validos))
      const otros = [...new Set(((v.data ?? []) as { asset_id: string }[]).map(f => f.asset_id))]
        .filter(id => !conocidos.has(id))
      validos = [...validos, ...(await leerEquipos(otros, 'id'))]
      hijos = await leerEquipos(idsDe(validos), 'parent_id')
      cob = await coberturas(db, idsDe([...validos, ...hijos]), employeeId)
    }
  }
  // Bloquea una solicitud viva que NO se va a reemplazar.
  const bloquea = (id: string) => vivas(id).some(s => !reemplazadas.has(s.id))

  // Un hijo cuyo principal también va en la hoja se imprime dentro de él; si no (su principal no se
  // pidió, o ya tiene hoja), es un equipo más.
  const idsValidos = new Set(idsDe(validos))
  const raices = validos.filter(a => !(a.parent_id && idsValidos.has(a.parent_id)) && !bloquea(a.id))
  const idsRaices = new Set(idsDe(raices))
  const sueltos = validos.filter(a =>
    a.parent_id && idsValidos.has(a.parent_id) && !idsRaices.has(a.parent_id) && !bloquea(a.id))
  const orden = (id: string) => { const i = pedidos.indexOf(id); return i === -1 ? pedidos.length : i }
  const principales = [...raices, ...sueltos].sort((a, b) => orden(a.id) - orden(b.id))
  if (principales.length === 0) return { estado: 'ya_existia' }
  const idsPrincipales = new Set(idsDe(principales))
  const hijosDe = (id: string) =>
    hijos.filter(h => h.parent_id === id && !idsPrincipales.has(h.id) && !bloquea(h.id))
  const aAnular = [...reemplazadas]
  // Hojas pendientes de un titular anterior sobre estos mismos equipos: obsoletas, se anulan al emitir.
  const obsoletas = await pendientesDeOtros(
    db, idsDe([...principales, ...principales.flatMap(a => hijosDe(a.id))]), employeeId,
  )

  // ── Comprobaciones que pueden fallar, ANTES de anular o subir nada ──
  const correo = (persona.email ?? '').trim()
  if (!CORREO_VALIDO.test(correo)) {
    return { estado: 'sin_correo', mensaje: 'La persona no tiene un correo corporativo válido' }
  }
  const base = urlBaseFirma()
  if (!base.ok) return error(base.error)

  // El texto es de la empresa de la persona: el ámbito acota, y el `eq` fija UNA empresa aunque el
  // ámbito sea de varias (si no, habría un texto activo por empresa y `maybeSingle` fallaría).
  const lt = await db.tabla('rrhh_plantillas_documento', 'version,titulo,texto')
    .eq('empresa_id', empresaId).eq('codigo', CODIGO_PLANTILLA).eq('activa', true).maybeSingle()
  if (lt.error) return error(`No se pudo leer el texto de la hoja: ${lt.error.message}`)
  const plantilla = lt.data as { version: number; titulo: string; texto: string } | null
  if (!plantilla) return error('Tu empresa no tiene un texto activo de la hoja de responsabilidad. Cárgalo en Plantillas')

  const lem = await sb.from('rrhh_empresas').select('nombre').eq('id', empresaId).maybeSingle()
  if (lem.error) return error(`No se pudo leer la empresa: ${lem.error.message}`)
  const empresaNombre = ((lem.data as { nombre: string } | null)?.nombre ?? '').trim()
  if (!empresaNombre) return error('No se encontró la empresa de la persona')

  // El encargado: quien pide, por su correo en `employees`; si no está, el correo.
  const lenc = await db.tabla('employees', 'first_name,last_name').eq('email', ctx.email).limit(1)
  const encargado = !lenc.error && lenc.data?.[0] ? nombreDe(lenc.data[0] as FilaPersona) : ''

  const equipos = principales.map(a => aEquipoHoja(a, hijosDe(a.id)))
  const ahora = new Date()
  const datos: DatosHoja = {
    fecha: fechaCorta(ahora),
    personaNombre: nombreDe(persona),
    empresaNombre,
    encargadoNombre: encargado || ctx.email,
    emitidoPor: ctx.email,
    emitidoEl: fechaHoraCorta(ahora),
    equipos,
  }

  let bytes: Uint8Array
  try {
    bytes = await renderizarHoja({ titulo: plantilla.titulo, bloques: armarBloques(plantilla.texto, datos), datos })
  } catch (e) {
    if (e instanceof ErrorHoja) return error(e.message)
    throw e
  }

  // ── Desde acá hay un PDF en Storage: si algo falla antes de crear la solicitud, se borra ──
  const path = `descargos/${empresaId}/${randomUUID()}.pdf`
  const subida = await sb.storage.from(BUCKET_FIRMAS).upload(path, bytes, { contentType: 'application/pdf', upsert: false })
  if (subida.error) return error(`No se pudo guardar el PDF de la hoja: ${subida.error.message}`)
  const descartar = async () => {
    try {
      const { error: e } = await sb.storage.from(BUCKET_FIRMAS).remove([path])
      if (e) console.error('[firma] hoja de equipos: PDF huérfano sin borrar:', e.message)
    } catch (e) {
      console.error('[firma] hoja de equipos: PDF huérfano sin borrar:', e instanceof Error ? e.message : e)
    }
  }
  limpieza.descartar = descartar

  const fallaAnular = await anularPendientes(db, [...aAnular, ...obsoletas])
  if (fallaAnular) {
    await descartar()
    return error(`No se pudo anular la hoja pendiente anterior: ${fallaAnular}`)
  }
  const libre = await liberarPendientes(db, employeeId, path, null)
  if (!libre.ok) {
    await descartar()
    return error(libre.error)
  }

  // Desde que `emitir` arranca la solicitud puede existir y apuntar al PDF (su insert ocurre dentro):
  // una excepción dentro o después de él ya no debe borrar el PDF de una solicitud viva.
  limpieza.descartar = null
  const r = await emitir(
    ctx, empresaId, employeeId, { correo, nombre: persona.first_name ?? '' },
    {
      nombre: nombreSolicitud(equipos),
      path,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      version: plantilla.version,
    },
    null, base.base, aAnular.length > 0, ORIGEN,
  )
  const solicitudId = r.ok ? r.id : r.solicitudId
  if (!solicitudId) {
    await descartar()
    if (!r.ok && r.error === YA_HAY_PENDIENTE) {
      return { estado: 'ya_existia', mensaje: 'Ya hay una hoja de responsabilidad pendiente para esa persona' }
    }
    return error(r.ok ? ERROR_GENERICO : r.error)
  }

  // ── Con la solicitud creada, los equipos que cubre (con su foto) ──
  const filas = principales.flatMap(a => [
    { solicitud_id: solicitudId, asset_id: a.id, datos: aEquipoHoja(a, hijosDe(a.id)) },
    ...hijosDe(a.id).map(h => ({
      solicitud_id: solicitudId, asset_id: h.id, datos: { ...aEquipoHoja(h, []), accesorioDe: a.id },
    })),
  ])
  const fallaVinculo = await db.upsertarEnEmpresa(
    'rrhh_solicitud_equipos', empresaId, filas, { onConflict: 'solicitud_id,asset_id', ignoreDuplicates: true },
  )
  if (fallaVinculo) {
    // Sin vínculo nadie sabría que esos equipos tienen hoja: se anula para no dejar una huérfana.
    console.error('[firma] hoja de equipos: no se pudieron vincular los equipos:', fallaVinculo)
    await anularPendientes(db, [solicitudId])
    return error('No se pudo registrar qué equipos cubre la hoja, así que se anuló. Vuelve a pedirla.')
  }

  return r.ok
    ? { estado: 'solicitado', solicitudId }
    : { estado: 'no_enviado', mensaje: r.error, solicitudId }
}

/**
 * Cierre de ciclo (spec §5.7): anula, ENTERAS, las solicitudes `pendiente` que cubren alguno de
 * estos equipos. Las `firmada` no se tocan. Nunca lanza: un fallo se registra y ya.
 */
export async function anularHojasPendientesDeEquipos(ctx: Contexto, assetIds: string[]): Promise<void> {
  try {
    const ids = [...new Set((assetIds ?? []).filter(i => typeof i === 'string' && i.trim()))]
    if (ids.length === 0) return
    const db = clienteConAmbito(ctx.ambito)
    const { data, error: e } = await db.tabla('rrhh_solicitud_equipos', 'solicitud_id').in('asset_id', ids)
    if (e) {
      console.error('[firma] hoja de equipos: no se pudieron leer las hojas a anular:', e.message)
      return
    }
    const solicitudes = [...new Set(((data ?? []) as { solicitud_id: string }[]).map(f => f.solicitud_id))]
    await anularPendientes(db, solicitudes)
  } catch (e) {
    console.error('[firma] hoja de equipos: no se pudieron anular las hojas pendientes:', e instanceof Error ? e.message : e)
  }
}
