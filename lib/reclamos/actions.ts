'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireReclamosPerms } from './guard'
import { logAudit } from './audit'
import { crearReclamoGMSchema } from './schemas'
import { puedeTransicionar, ESTADO_META } from './estados'
import { buscarPolizas, type Poliza } from './polizas'
import { getReclamo } from './queries'
import { registrarBusqueda, getBusquedasRecientes } from './busquedas'
import type { EstadoReclamo, ReclamoBusqueda } from './types'

const revalidate = () => revalidatePath('/portales/seguros/reclamos', 'layout')

export async function buscarPolizasAction(
  identidad: string,
): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return { ok: false, error: 'No tienes permiso para crear reclamos' }

  const res = await buscarPolizas(identidad)
  if (res.ok && res.polizas.length > 0) {
    await registrarBusqueda(
      email,
      identidad,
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

export async function crearReclamoGM(
  input: unknown,
): Promise<{ success: true; id: string } | { error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return { error: 'No tienes permiso para crear reclamos' }

  const parsed = crearReclamoGMSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }
  const d = parsed.data

  const sb = getSupabase()
  const { data: reclamo, error } = await sb
    .from('reclamos')
    .insert({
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
    contenido: `Reclamo ${reclamo.numero} creado (Gastos Médicos). Pendiente de sincronizar con Salesforce.`,
  })
  if (notaError) console.error(`[reclamos] nota de creación no registrada para ${reclamo.id}:`, notaError.message)
  await logAudit(email, 'crear', reclamo.id, { tipo: 'gastos_medicos', numero: reclamo.numero })
  revalidate()
  return { success: true, id: reclamo.id }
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
