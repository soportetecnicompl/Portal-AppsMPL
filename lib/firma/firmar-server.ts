import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { getSupabase } from '@/lib/supabase/server'
import { ambitoUna } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { rutaDocumento } from '@/lib/rrhh/documentos'
import { BUCKET as BUCKET_DOCUMENTOS } from '@/lib/rrhh/documentos-server'
import { validarImagenFirma } from './imagen-firma'
import { registrarIntento } from './limite'
import { sellarPdf } from './sellar'
import { BUCKET_FIRMAS } from './server'
import { estadoEfectivo, puedeFirmar, type EstadoSolicitud } from './solicitud'
import { hashToken } from './token'

/**
 * Núcleo de la firma pública por enlace. NO es 'use server': recibe el contexto (IP, user agent)
 * como parámetro, y si fuera una acción el navegador lo elegiría (IP falsa en la evidencia y para
 * saltarse el límite). Las acciones de `firmar.ts` lo arman desde los encabezados de la petición.
 *
 * ── Endpoint SIN sesión ──
 * Usa el cliente de servicio. La única consulta que no va acotada es la que halla la solicitud por
 * el hash del token (el token ES la credencial; ahí se descubre la empresa). Todo lo demás pasa por
 * `clienteConAmbito(ambitoUna(<empresa de esa solicitud>))`: nunca se confía en un id del cliente.
 *
 * ── El «no» es uno solo ──
 * Enlace inexistente, vencido, usado, anulado, entrada inválida, límite superado, archivo alterado
 * o cualquier error interno devuelven el MISMO `{ ok: false }`, sin texto. Ningún error se registra
 * con el token ni con datos del firmante.
 *
 * ── Quién gana si llegan dos firmas a la vez ──
 * El PDF firmado se sube a una ruta determinista (derivada de la solicitud) con `upsert: false`: el
 * segundo envío falla ahí. Quien subió ES dueño de ese objeto y solo él lo borra si algo falla
 * después. Luego la clave única `rrhh_firmas.solicitud_id` es el árbitro final.
 *
 * ── Fallos a medias (decisión) ──
 *  · Antes de insertar `rrhh_firmas`: se borra lo subido por este envío y se responde `{ ok: false }`;
 *    el enlace sigue vigente y se puede reintentar.
 *  · Con `rrhh_firmas` ya insertada la firma es evidencia válida y es inmutable: se responde
 *    `{ ok: true }` pase lo que pase después. Si no se pudo marcar la solicitud `firmada`, o no se
 *    pudo registrar el documento en el expediente, se deja un `console.error` con el id de la
 *    solicitud (sin secretos) para conciliar. Un segundo envío igual no puede prosperar: la subida
 *    del PDF firmado a la ruta determinista ya existe y la clave única lo rechaza.
 *  · Si el objeto huérfano quedara sin fila (caída entre subir e insertar), esa solicitud no se
 *    puede firmar: RRHH la anula y pide otra (ruta nueva).
 */

export interface ContextoFirma { ip: string; userAgent: string }
export interface DatosFirma {
  metodo: 'dibujada' | 'escrita'
  nombre: string
  imagenPng?: string
  acepto: true
}
export type RespuestaSolicitud = { ok: true; nombre: string; pdfUrl: string } | { ok: false }
export type RespuestaFirma = { ok: true } | { ok: false }

const NEGATIVO = (): { ok: false } => ({ ok: false })
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/
const MAX_NOMBRE = 120
const SEGUNDOS_URL = 300
const MAX_IP = 64
const MAX_UA = 500

interface Solicitud {
  id: string
  empresa_id: string
  employee_id: string
  estado: EstadoSolicitud
  caduca_el: string
  proceso_tarea_id: string | null
  plantilla_nombre: string
  plantilla_storage_path: string
  plantilla_sha256: string
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

/**
 * Cuenta un intento y dice si sigue dentro del tope. La clave es la IP; si la petición no trae
 * ninguna, NO se usa un cubo compartido (bloquearía a todos los que tampoco la traen): se cuenta por
 * el hash del token, que sigue limitando los intentos sobre ESE enlace.
 */
async function dentroDelLimite(ctx: ContextoFirma, token: unknown): Promise<boolean> {
  const ip = (ctx.ip || '').trim()
  const clave = ip || `tok:${hashToken(typeof token === 'string' ? token : '').slice(0, 24)}`
  return (await registrarIntento(clave, new Date())).permitido
}

/** La solicitud del token, solo si todavía se puede firmar. */
async function cargarSolicitud(token: unknown): Promise<Solicitud | null> {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null
  const { data, error } = await getSupabase()
    .from('rrhh_solicitudes_firma')
    .select('id,empresa_id,employee_id,estado,caduca_el,proceso_tarea_id,plantilla_nombre,plantilla_storage_path,plantilla_sha256')
    .eq('token_hash', hashToken(token))
    .maybeSingle()
  if (error || !data) return null
  const s = data as Solicitud
  if (!puedeFirmar(estadoEfectivo({ estado: s.estado, caduca_el: s.caduca_el }, new Date()))) return null
  return s
}

export async function solicitudPublica(token: string, ctx: ContextoFirma): Promise<RespuestaSolicitud> {
  try {
    // Solo cuenta el acceso que FALLA: abrir la página con un enlace bueno no gasta intentos (el
    // límite está para frenar el adivinar enlaces y el envío repetido, no al firmante legítimo).
    const s = await cargarSolicitud(token)
    if (!s) {
      await dentroDelLimite(ctx, token)
      return NEGATIVO()
    }
    const { data, error } = await getSupabase().storage
      .from(BUCKET_FIRMAS).createSignedUrl(s.plantilla_storage_path, SEGUNDOS_URL)
    if (error || !data?.signedUrl) return NEGATIVO()
    return { ok: true, nombre: s.plantilla_nombre, pdfUrl: data.signedUrl }
  } catch {
    return NEGATIVO()
  }
}

interface Validado { metodo: 'dibujada' | 'escrita'; nombre: string; imagen?: Uint8Array }

function validar(datos: unknown): Validado | null {
  if (!datos || typeof datos !== 'object') return null
  const d = datos as Record<string, unknown>
  if (d.acepto !== true) return null
  if (d.metodo !== 'dibujada' && d.metodo !== 'escrita') return null
  if (typeof d.nombre !== 'string') return null
  const nombre = d.nombre.trim()
  if (nombre.length === 0 || nombre.length > MAX_NOMBRE || /[\u0000-\u001f\u007f]/.test(nombre)) return null
  if (d.metodo === 'escrita') return { metodo: 'escrita', nombre }
  if (typeof d.imagenPng !== 'string') return null
  const img = validarImagenFirma(d.imagenPng)
  if (!img.ok) return null
  return { metodo: 'dibujada', nombre, imagen: img.bytes }
}

export async function firmarConContexto(
  token: string, datos: DatosFirma, ctx: ContextoFirma,
): Promise<RespuestaFirma> {
  // Lo que cuesta menos va primero: una entrada inválida no toca la base ni cuenta un intento.
  const v = validar(datos)
  if (!v) return NEGATIVO()
  try {
    if (!(await dentroDelLimite(ctx, token))) return NEGATIVO()
    const s = await cargarSolicitud(token)
    if (!s) return NEGATIVO()

    const sb = getSupabase()
    // Se firma la COPIA que la solicitud guardó, no la plantilla viva (que pudo reemplazarse).
    const bajada = await sb.storage.from(BUCKET_FIRMAS).download(s.plantilla_storage_path)
    if (bajada.error || !bajada.data) return NEGATIVO()
    const original = new Uint8Array(await bajada.data.arrayBuffer())
    if (sha256(original) !== s.plantilla_sha256) return NEGATIVO() // alterado en el bucket

    const ahora = new Date()
    const firmado = await sellarPdf(original, {
      nombre: v.nombre, metodo: v.metodo, imagenPng: v.imagen, fecha: ahora, hashOriginal: s.plantilla_sha256,
    })

    // Rutas deterministas por solicitud + upsert:false: el segundo envío falla en la subida.
    const rutaPdf = `firmados/${s.empresa_id}/${s.id}.pdf`
    const rutaImg = `firmas/${s.empresa_id}/${s.id}.png`
    const bucket = sb.storage.from(BUCKET_FIRMAS)
    const subePdf = await bucket.upload(rutaPdf, firmado, { contentType: 'application/pdf', upsert: false })
    if (subePdf.error) return NEGATIVO() // no es nuestro: no se borra nada
    const propios = [rutaPdf]
    if (v.imagen) {
      const subeImg = await bucket.upload(rutaImg, v.imagen, { contentType: 'image/png', upsert: false })
      if (subeImg.error) {
        await bucket.remove(propios)
        return NEGATIVO()
      }
      propios.push(rutaImg)
    }

    const db = clienteConAmbito(ambitoUna(s.empresa_id))
    const sha256Firmado = sha256(firmado)
    const firma = await db.insertarEnEmpresa('rrhh_firmas', s.empresa_id, {
      solicitud_id: s.id,
      metodo: v.metodo,
      nombre_firmante: v.nombre,
      imagen_firma_path: v.imagen ? rutaImg : null,
      sha256_original: s.plantilla_sha256,
      sha256_firmado: sha256Firmado,
      ip: (ctx.ip || '').trim().slice(0, MAX_IP) || 'desconocida',
      user_agent: (ctx.userAgent || '').slice(0, MAX_UA),
      firmado_el: ahora.toISOString(),
      pdf_firmado_path: rutaPdf,
    })
    if (firma.error || firma.data.length === 0) {
      // Un error del insert puede ser ambiguo (la fila se escribió y la respuesta se perdió). Borrar
      // el PDF en ese caso dejaría una firma inmutable apuntando a nada: se vuelve a leer ANTES.
      const { data: fila, error: errorLectura } = await db
        .tabla('rrhh_firmas', 'id,sha256_firmado,pdf_firmado_path')
        .eq('solicitud_id', s.id)
        .maybeSingle()
      const f = fila as { sha256_firmado: string; pdf_firmado_path: string } | null
      if (errorLectura) return NEGATIVO() // no se sabe: no se borra nada (huérfano > evidencia rota)
      if (!f) {
        await bucket.remove(propios) // de verdad no hay firma: se limpia lo que subimos
        return NEGATIVO()
      }
      // Hay fila: si es la nuestra, la firma quedó registrada y se sigue; si no, no tocamos nada.
      if (f.pdf_firmado_path !== rutaPdf || f.sha256_firmado !== sha256Firmado) return NEGATIVO()
    }

    // ── Desde aquí la firma existe y es inmutable: todo lo demás es conciliable ──
    const marca = await db.escribir(
      'rrhh_solicitudes_firma', s.id, { estado: 'firmada' }, 'Esa solicitud', { estado: 'pendiente' },
    )
    if (marca) console.error(`[firma] solicitud ${s.id}: firmada pero sin marcar (${marca})`)

    await registrarEnExpediente(s, firmado, db)
    return { ok: true }
  } catch {
    return NEGATIVO()
  }
}

/**
 * Copia el PDF firmado al bucket del expediente (donde `obtenerUrlDescarga` firma sus URL) y lo
 * registra como `descargo_firmado`. Best-effort: la evidencia ya está en `rrhh_firmas`.
 */
async function registrarEnExpediente(
  s: Solicitud, firmado: Uint8Array, db: ReturnType<typeof clienteConAmbito>,
) {
  const bucket = getSupabase().storage.from(BUCKET_DOCUMENTOS)
  const nombre = `${s.plantilla_nombre} (firmado).pdf`.slice(0, 120)
  const path = rutaDocumento(s.employee_id, nombre, randomUUID())
  try {
    const sube = await bucket.upload(path, firmado, { contentType: 'application/pdf', upsert: false })
    if (sube.error) {
      console.error(`[firma] solicitud ${s.id}: no se copió el firmado al expediente`)
      return
    }
    const doc = await db.insertarEnEmpresa('rrhh_documentos', s.empresa_id, {
      employee_id: s.employee_id,
      tipo: 'descargo_firmado',
      ...(s.proceso_tarea_id ? { proceso_tarea_id: s.proceso_tarea_id } : {}),
      storage_path: path,
      nombre_original: nombre,
      tipo_mime: 'application/pdf',
      tamano_bytes: firmado.length,
      subido_por_email: '',
      notas: 'Firmado electrónicamente por enlace',
    })
    if (doc.error || doc.data.length === 0) {
      await bucket.remove([path]) // la ruta lleva un uuid propio: es nuestra
      console.error(`[firma] solicitud ${s.id}: firmado sin registrar en el expediente`)
    }
  } catch {
    console.error(`[firma] solicitud ${s.id}: error al registrar en el expediente`)
  }
}
