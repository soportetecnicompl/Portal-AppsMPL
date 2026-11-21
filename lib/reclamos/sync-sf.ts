import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { getAdjuntos, BUCKET } from './adjuntos-server'
import { getReclamo } from './queries'
import { cabecerasWebhook } from './webhook-auth'
import type { ClaseFalloEnvio } from './registro'

/**
 * Campos que espera `POST /webhook/reclamo-gastos-medicos`. Los nombres son
 * los del flujo y no se pueden cambiar desde aquí: `iddetalle` en minúsculas,
 * `Diagnostico` con mayúscula inicial.
 *
 * `reclamo_id` (UUID de Supabase) viaja como llave de deduplicación en n8n.
 */
export interface PayloadReclamoSF {
  identidad: string
  iddetalle: string
  Diagnostico: string
  total: number
  dependienteid: string
  reclamo_id: string
  /** Correo del usuario del portal que creó el reclamo: el flujo lo usa para asignar el propietario del Case. */
  creador_email: string
  /** AAAA-MM-DD; el flujo la mapea al campo "Fecha del Gasto" (Primer_Sintoma__c) del Case. */
  fecha_gasto: string
}

export interface ArchivoAdjunto {
  nombre: string
  tipo: string
  datos: Blob
}

/**
 * Arma el multipart. El flujo recibe los binarios y los reenvía a Drive
 * usando su `fileName`, así que el nombre original tiene que viajar intacto.
 */
export function construirFormData(payload: PayloadReclamoSF, archivos: ArchivoAdjunto[]): FormData {
  const fd = new FormData()
  fd.append('identidad', payload.identidad)
  fd.append('iddetalle', payload.iddetalle)
  fd.append('Diagnostico', payload.Diagnostico)
  fd.append('total', String(payload.total))
  // El flujo hace `dependienteid || null`: mandarlo vacío no aporta nada
  if (payload.dependienteid) fd.append('dependienteid', payload.dependienteid)
  fd.append('reclamo_id', payload.reclamo_id)
  fd.append('creador_email', payload.creador_email)
  // El flujo hace `fecha_gasto || null`: vacía no aporta nada
  if (payload.fecha_gasto) fd.append('fecha_gasto', payload.fecha_gasto)

  archivos.forEach((a, i) => {
    fd.append(`archivo${i}`, new File([a.datos], a.nombre, { type: a.tipo }))
  })
  return fd
}

const TIMEOUT_MS = 120_000

/**
 * Envía el reclamo al webhook y devuelve el identificador de Salesforce.
 * Se llama después de haber guardado en Supabase: si esto falla, el reclamo
 * ya está a salvo y se puede reintentar.
 */
export async function enviarReclamoASalesforce(
  reclamoId: string,
): Promise<{ ok: true; sfId: string; sfCaseId: string | null } | { ok: false; error: string; clase: ClaseFalloEnvio }> {
  const url = process.env.RECLAMO_GM_WEBHOOK_URL
  if (!url) return { ok: false, clase: 'configuracion', error: 'Configuración faltante: RECLAMO_GM_WEBHOOK_URL' }
  const auth = cabecerasWebhook()
  // `cabecerasWebhook` solo falla por configuración faltante (N8N_WEBHOOK_SECRET), así que la
  // clase se pone acá y no allá: ese helper lo usan otros caminos que no clasifican.
  if (!auth.ok) return { ...auth, clase: 'configuracion' }

  const reclamo = await getReclamo(reclamoId)
  if (!reclamo) return { ok: false, clase: 'reclamo-inexistente', error: 'El reclamo no existe' }

  const datos = reclamo.datos_tipo as {
    diagnostico?: string
    total?: number
    detalle_id?: string
    dependiente_id?: string
  }
  if (!datos.detalle_id) return { ok: false, clase: 'sin-poliza', error: 'El reclamo no tiene la referencia de la póliza (detalle_id)' }

  const sb = getSupabase()
  const adjuntos = await getAdjuntos(reclamoId)
  const archivos: ArchivoAdjunto[] = []
  for (const a of adjuntos) {
    const { data, error } = await sb.storage.from(BUCKET).download(a.storage_path)
    if (error || !data) {
      // El nombre original del adjunto NO entra en el mensaje: es dato de salud, y este texto
      // viaja al registro, a `reclamos.sf_sync_error` y a una nota del reclamo. Ver registro.ts.
      return { ok: false, clase: 'adjunto-ilegible', error: 'No se pudo leer un archivo adjunto del bucket' }
    }
    archivos.push({ nombre: a.nombre_original, tipo: a.tipo_mime, datos: data })
  }

  const fd = construirFormData(
    {
      identidad: reclamo.asegurado_identidad,
      iddetalle: datos.detalle_id,
      Diagnostico: datos.diagnostico ?? '',
      total: datos.total ?? 0,
      dependienteid: datos.dependiente_id ?? '',
      reclamo_id: reclamoId,
      creador_email: reclamo.creado_por_email ?? '',
      fecha_gasto: reclamo.fecha_gasto ?? '',
    },
    archivos,
  )

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: 'POST',
      body: fd,
      headers: auth.headers,
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) return { ok: false, clase: 'rechazo-remoto', error: `El flujo respondió ${res.status}` }

    const cuerpo: unknown = await res.json().catch(() => null)
    const sfId = extraerSfId(cuerpo)
    if (!sfId) return { ok: false, clase: 'respuesta-invalida', error: 'El flujo respondió sin identificador de Salesforce' }
    return { ok: true, sfId, sfCaseId: extraerCaseId(cuerpo) }
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, clase: 'tiempo-agotado', error: 'El envío a Salesforce tardó demasiado. Puedes reintentarlo.' }
    }
    return { ok: false, clase: 'sin-conexion', error: 'No se pudo conectar con el flujo de Salesforce' }
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * El flujo responde con `{ case_number, status }` desde su nodo "Responder
 * Cliente". Se aceptan también otras formas plausibles por si el flujo cambia,
 * antes de darlo por fallido.
 */
function extraerSfId(cuerpo: unknown): string | null {
  if (!cuerpo || typeof cuerpo !== 'object') return null
  if (Array.isArray(cuerpo)) return cuerpo.length > 0 ? extraerSfId(cuerpo[0]) : null
  const o = cuerpo as Record<string, unknown>
  for (const clave of ['case_number', 'id', 'Id', 'caseId', 'CaseNumber', 'caseNumber', 'sf_id']) {
    const v = o[clave]
    if (typeof v === 'string' && v.trim()) return v
    if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  }
  return null
}

/**
 * Id del registro Case (`case_id`), que el flujo devuelve junto al
 * `case_number` y sirve para armar el link directo a Salesforce. Las
 * respuestas viejas y la de dedup no lo traen: null.
 */
export function extraerCaseId(cuerpo: unknown): string | null {
  if (!cuerpo || typeof cuerpo !== 'object') return null
  if (Array.isArray(cuerpo)) return cuerpo.length > 0 ? extraerCaseId(cuerpo[0]) : null
  const v = (cuerpo as Record<string, unknown>).case_id
  return typeof v === 'string' && v.trim() ? v.trim() : null
}
