'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireReclamosPerms } from './guard'
import { logAudit } from './audit'
import { crearReclamoGMSchema } from './schemas'
import { puedeTransicionar, ESTADO_META } from './estados'
import { buscarPolizas, type Poliza } from './polizas'
import { getReclamo } from './queries'
import { registrarBusqueda, getBusquedasRecientes } from './busquedas'
import { validarArchivo, validarLote, rutaAdjunto, perteneceAlReclamo, formaValidaDePath } from './adjuntos'
import { validarFechaGasto, hoyISO } from './fecha-gasto'
import { enviarReclamoASalesforce } from './sync-sf'
import { getAdjuntos, getAdjunto, verificarObjetoSubido, BUCKET } from './adjuntos-server'
import type { EstadoReclamo, ReclamoBusqueda, ReclamoAdjunto } from './types'

const revalidate = () => revalidatePath('/portales/seguros/reclamos', 'layout')

export async function buscarPolizasAction(
  termino: string,
): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return { ok: false, error: 'No tienes permiso para crear reclamos' }

  const res = await buscarPolizas(termino)
  if (res.ok && res.polizas.length > 0) {
    await registrarBusqueda(
      email,
      termino,
      res.polizas[0].nombre_titular ?? res.polizas[0].cliente_principal ?? '',
      res.polizas.length,
    )
  }
  return res
}

export async function busquedasRecientesAction(): Promise<ReclamoBusqueda[]> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return []
  return getBusquedasRecientes(email)
}

/** Resultado del envío a Salesforce que el wizard muestra en su paso final. */
export type SincronizacionResultado =
  | { ok: true; caseNumber: string; caseId: string | null }
  | { ok: false; error: string }

export async function crearReclamoGM(
  input: unknown,
): Promise<{ success: true; id: string; numero: string; sync: SincronizacionResultado } | { error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return { error: 'No tienes permiso para crear reclamos' }

  const parsed = crearReclamoGMSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }
  const d = parsed.data

  // El schema solo valida el formato (AAAA-MM-DD); la regla de negocio (vacía
  // o futura bloquean, fecha calendárica real) vive en validarFechaGasto y en
  // el cliente (nuevo-wizard) corre para dar feedback inmediato. Aquí se
  // repite porque una llamada directa a esta action se saltaría el cliente.
  // El aviso de vigencia no aplica: es solo advertencia y necesita datos de
  // póliza que esta action no tiene.
  const fechaCheck = validarFechaGasto(d.fecha_gasto, hoyISO())
  if (!fechaCheck.ok) return { error: fechaCheck.error }

  const sb = getSupabase()
  const { data: reclamo, error } = await sb
    .from('reclamos')
    .insert({
      id: d.id,
      tipo_id: 'gastos_medicos',
      estado: 'nuevo',
      poliza_numero: d.poliza_numero,
      aseguradora: d.aseguradora,
      asegurado_nombre: d.asegurado_nombre,
      asegurado_identidad: d.asegurado_identidad,
      afectado_nombre: d.afectado_nombre,
      fecha_gasto: d.fecha_gasto,
      datos_tipo: d.datos_tipo,
      sf_sync_estado: 'pendiente',
      creado_por_email: email,
    })
    .select('id, numero')
    .single()

  if (error || !reclamo) return { error: error?.message ?? 'No se pudo crear el reclamo' }

  const { error: notaError } = await sb.from('reclamo_notas').insert({
    reclamo_id: reclamo.id,
    autor_email: email,
    tipo: 'sistema',
    contenido: `Reclamo ${reclamo.numero} creado (Gastos Médicos).`,
  })
  if (notaError) console.error(`[reclamos] nota de creación no registrada para ${reclamo.id}:`, notaError.message)

  // Los archivos ya están en el bucket (se subieron en el paso 2, antes de que
  // este reclamo existiera): ahora que hay una fila en reclamos, se registran
  // todos de una vez. Tiene que pasar antes del envío a Salesforce, que lee
  // los adjuntos con getAdjuntos. Antes de insertar cada fila se verifica que
  // el path pertenezca a este reclamo (un cliente manipulado podría mandar el
  // path de OTRO reclamo) y, además, contra el objeto real del bucket (el
  // navegador pudo reportar mal el tamaño o el tipo): si algo no coincide se
  // omite esa fila y se deja constancia en consola, pero el reclamo se crea
  // igual — el mismo criterio que la nota de creación. Si el insert del lote
  // falla, mismo criterio.
  if (d.adjuntos.length > 0) {
    const validos: typeof d.adjuntos = []
    for (const a of d.adjuntos) {
      if (!perteneceAlReclamo(a.path, reclamo.id)) {
        console.error(`[reclamos] adjunto omitido para ${reclamo.id} (${a.nombre}): el path no pertenece a este reclamo`)
        continue
      }
      const v = await verificarObjetoSubido(a.path, a.tamano_bytes, a.tipo_mime)
      if (v.ok) validos.push(a)
      else console.error(`[reclamos] adjunto omitido para ${reclamo.id} (${a.nombre}):`, v.error)
    }
    if (validos.length > 0) {
      const { error: adjError } = await sb.from('reclamo_adjuntos').insert(
        validos.map(a => ({
          reclamo_id: reclamo.id,
          storage_path: a.path,
          nombre_original: a.nombre,
          tipo_mime: a.tipo_mime,
          tamano_bytes: a.tamano_bytes,
          subido_por_email: email,
        })),
      )
      if (adjError) console.error(`[reclamos] adjuntos no registrados para ${reclamo.id}:`, adjError.message)
    }
  }

  await logAudit(email, 'crear', reclamo.id, { tipo: 'gastos_medicos', numero: reclamo.numero })

  // El reclamo ya está a salvo en Supabase. Si el envío falla, se marca y se
  // puede reintentar: al revés se perdería la captura del usuario.
  const envio = await enviarReclamoASalesforce(reclamo.id)
  if (envio.ok) {
    await sb.from('reclamos')
      .update({ sf_reclamo_id: envio.sfId, sf_case_id: envio.sfCaseId, sf_sync_estado: 'sincronizado', sf_sync_error: null })
      .eq('id', reclamo.id)
    await sb.from('reclamo_adjuntos')
      .update({ sf_sync_estado: 'sincronizado' })
      .eq('reclamo_id', reclamo.id)
    await logAudit(email, 'sincronizar', reclamo.id, { sfId: envio.sfId })
  } else {
    await sb.from('reclamos')
      .update({ sf_sync_estado: 'error', sf_sync_error: envio.error })
      .eq('id', reclamo.id)
    await sb.from('reclamo_notas').insert({
      reclamo_id: reclamo.id,
      autor_email: email,
      tipo: 'sistema',
      contenido: `No se pudo enviar a Salesforce: ${envio.error}`,
    })
    await logAudit(email, 'sincronizar', reclamo.id, { error: envio.error })
  }

  revalidate()
  return {
    success: true,
    id: reclamo.id,
    numero: reclamo.numero,
    sync: envio.ok
      ? { ok: true, caseNumber: envio.sfId, caseId: envio.sfCaseId }
      : { ok: false, error: envio.error },
  }
}

export async function cambiarEstado(
  reclamoId: string,
  siguiente: EstadoReclamo,
): Promise<{ success: true } | { error: string }> {
  const { email, perms, esAdmin } = await requireReclamosPerms()
  if (!perms.canEdit) return { error: 'No tienes permiso para cambiar el estado' }

  const reclamo = await getReclamo(reclamoId)
  if (!reclamo) return { error: 'Reclamo no encontrado' }

  if (!puedeTransicionar(reclamo.estado, siguiente, esAdmin)) {
    return { error: 'Transición de estado no permitida' }
  }

  const sb = getSupabase()
  const { error } = await sb
    .from('reclamos')
    .update({ estado: siguiente, updated_at: new Date().toISOString() })
    .eq('id', reclamoId)
  if (error) return { error: error.message }

  const { error: notaError } = await sb.from('reclamo_notas').insert({
    reclamo_id: reclamoId,
    autor_email: email,
    tipo: 'cambio_estado',
    contenido: `Estado cambiado de "${ESTADO_META[reclamo.estado].label}" a "${ESTADO_META[siguiente].label}"`,
    estado_anterior: reclamo.estado,
    estado_nuevo: siguiente,
  })
  if (notaError) console.error(`[reclamos] nota de cambio de estado no registrada para ${reclamoId}:`, notaError.message)
  await logAudit(email, 'cambiar_estado', reclamoId, { de: reclamo.estado, a: siguiente })
  revalidate()
  return { success: true }
}

export async function agregarNota(
  reclamoId: string,
  contenido: string,
): Promise<{ success: true } | { error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canEdit) return { error: 'No tienes permiso para agregar notas' }
  const texto = contenido.trim()
  if (!texto) return { error: 'La nota no puede estar vacía' }

  const sb = getSupabase()
  const { error } = await sb.from('reclamo_notas').insert({
    reclamo_id: reclamoId,
    autor_email: email,
    tipo: 'nota',
    contenido: texto,
  })
  if (error) return { error: error.message }
  await logAudit(email, 'nota', reclamoId)
  revalidate()
  return { success: true }
}

/**
 * Consulta en Salesforce los reclamos de un cliente, para el panel del tablero.
 * A diferencia de buscarPolizasAction no exige `canCreate`: consultar es lectura
 * y quien puede ver el tablero puede consultar. No registra la búsqueda en el
 * historial, que es una comodidad del wizard.
 */
export async function reclamosDeSalesforceAction(
  identidad: string,
): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }> {
  await requireReclamosPerms()
  return buscarPolizas(identidad)
}

/**
 * Firma un permiso de subida. El archivo NO pasa por aquí: las server actions
 * de Next cortan el cuerpo en 1 MB, así que el navegador sube directo al
 * bucket con este token y por el servidor solo viajan unos bytes.
 */
export async function firmarSubidaAction(
  reclamoId: string,
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  const { perms } = await requireReclamosPerms()
  if (!perms.canCreate && !perms.canEdit) return { ok: false, error: 'No tienes permiso para adjuntar documentos' }

  const v = validarArchivo(nombre, tipoMime, bytes)
  if (!v.ok) return { ok: false, error: v.error }

  const actuales = await getAdjuntos(reclamoId)
  const lote = validarLote(actuales.length, 1)
  if (!lote.ok) return { ok: false, error: lote.error }

  const path = rutaAdjunto(reclamoId, nombre, randomUUID())
  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo preparar la subida' }

  return { ok: true, path: data.path, token: data.token }
}

/** Registra el metadato después de que el navegador subió el archivo al bucket. */
export async function registrarAdjuntoAction(
  reclamoId: string,
  storagePath: string,
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<{ ok: true; adjunto: ReclamoAdjunto } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate && !perms.canEdit) return { ok: false, error: 'No tienes permiso para adjuntar documentos' }

  if (!perteneceAlReclamo(storagePath, reclamoId)) {
    return { ok: false, error: 'La ruta del archivo no corresponde a este reclamo' }
  }

  const verificacion = await verificarObjetoSubido(storagePath, bytes, tipoMime)
  if (!verificacion.ok) return { ok: false, error: verificacion.error }

  const { data, error } = await getSupabase()
    .from('reclamo_adjuntos')
    .insert({
      reclamo_id: reclamoId,
      storage_path: storagePath,
      nombre_original: nombre,
      tipo_mime: tipoMime,
      tamano_bytes: bytes,
      subido_por_email: email,
    })
    .select('*')
    .single()

  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo registrar el archivo' }
  await logAudit(email, 'adjuntar', reclamoId, { nombre, bytes })
  revalidate()
  return { ok: true, adjunto: data as ReclamoAdjunto }
}

/**
 * Borra del bucket un archivo que ya se subió pero que todavía no tiene fila
 * en reclamo_adjuntos: el caso del paso 2 del wizard, donde el reclamo aún no
 * existe. Mismos permisos que firmarSubidaAction, porque es la contraparte:
 * quien puede subir puede limpiar lo que subió antes de registrarlo.
 */
export async function eliminarObjetoSubidoAction(path: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { perms } = await requireReclamosPerms()
  if (!perms.canCreate && !perms.canEdit) return { ok: false, error: 'No tienes permiso para adjuntar documentos' }

  if (!formaValidaDePath(path)) return { ok: false, error: 'Ruta de archivo inválida' }

  const sb = getSupabase()
  // Un objeto ya registrado en reclamo_adjuntos solo se borra por
  // eliminarAdjuntoAction (que también borra su fila): si esta action lo
  // tocara, quedaría un metadato huérfano apuntando a un archivo inexistente.
  const { data: registrado } = await sb.from('reclamo_adjuntos').select('id').eq('storage_path', path).maybeSingle()
  if (registrado) return { ok: false, error: 'Este archivo ya está registrado' }

  const { error } = await sb.storage.from(BUCKET).remove([path])
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

export async function eliminarAdjuntoAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate && !perms.canEdit) return { ok: false, error: 'No tienes permiso para quitar documentos' }

  const adjunto = await getAdjunto(id)
  if (!adjunto) return { ok: false, error: 'El archivo ya no existe' }

  const sb = getSupabase()
  // Primero el archivo, después el metadato: si se borrara el metadato antes y
  // fallara el archivo, quedaría un huérfano invisible ocupando espacio.
  const { error: eStorage } = await sb.storage.from(BUCKET).remove([adjunto.storage_path])
  if (eStorage) return { ok: false, error: `No se pudo borrar el archivo: ${eStorage.message}` }

  const { error } = await sb.from('reclamo_adjuntos').delete().eq('id', id)
  if (error) return { ok: false, error: error.message }

  await logAudit(email, 'eliminar_adjunto', adjunto.reclamo_id, { nombre: adjunto.nombre_original })
  revalidate()
  return { ok: true }
}

export async function reintentarSincronizacionAction(
  reclamoId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tienes permiso para reintentar la sincronización' }

  const envio = await enviarReclamoASalesforce(reclamoId)
  const sb = getSupabase()

  if (!envio.ok) {
    await sb.from('reclamos').update({ sf_sync_estado: 'error', sf_sync_error: envio.error }).eq('id', reclamoId)
    await logAudit(email, 'sincronizar', reclamoId, { error: envio.error })
    revalidate()
    return { ok: false, error: envio.error }
  }

  await sb.from('reclamos')
    .update({ sf_reclamo_id: envio.sfId, sf_case_id: envio.sfCaseId, sf_sync_estado: 'sincronizado', sf_sync_error: null })
    .eq('id', reclamoId)
  await sb.from('reclamo_adjuntos').update({ sf_sync_estado: 'sincronizado' }).eq('reclamo_id', reclamoId)
  await sb.from('reclamo_notas').insert({
    reclamo_id: reclamoId,
    autor_email: email,
    tipo: 'sistema',
    contenido: 'Reenviado a Salesforce correctamente.',
  })
  await logAudit(email, 'sincronizar', reclamoId, { sfId: envio.sfId })
  revalidate()
  return { ok: true }
}

/** URL de descarga de vida corta. El bucket es privado: son datos médicos. */
export async function urlDescargaAction(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  await requireReclamosPerms()
  const adjunto = await getAdjunto(id)
  if (!adjunto) return { ok: false, error: 'El archivo ya no existe' }

  const { data, error } = await getSupabase().storage
    .from(BUCKET)
    .createSignedUrl(adjunto.storage_path, 300)
  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo generar el enlace' }
  return { ok: true, url: data.signedUrl }
}
