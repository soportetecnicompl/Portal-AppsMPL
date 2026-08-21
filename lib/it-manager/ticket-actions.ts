'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import type { TicketType, TicketStatus, TicketPriority } from './types'

const revalidate = async () => {
  revalidatePath('/portales/it-manager', 'layout')
  await notifyITManagerChange()
}

interface CreateTicketData {
  title: string
  description: string
  type: TicketType
  priority: TicketPriority
  employee_id?: string | null
  asset_id?: string | null
  license_id?: string | null
  created_by?: string
  assigned_to?: string
  notes?: string
}

export async function createTicket(data: CreateTicketData) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canTicket) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('tickets').insert({ ...data, status: 'abierto' })
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function updateTicket(id: string, data: Partial<{
  title: string
  description: string
  type: TicketType
  status: TicketStatus
  priority: TicketPriority
  employee_id: string | null
  asset_id: string | null
  license_id: string | null
  assigned_to: string
  notes: string
}>) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canTicket) return { error: 'No autorizado' }
  const sb = getSupabase()
  const update: Record<string, unknown> = { ...data, updated_at: new Date().toISOString() }
  if (data.status === 'resuelto') update.resolved_at = new Date().toISOString()
  if (data.status && data.status !== 'resuelto') update.resolved_at = null
  const { error } = await sb.from('tickets').update(update).eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function deleteTicket(id: string) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canDelete) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('tickets').delete().eq('id', id)
  if (error) return { error: error.message }
  await revalidate()
  return { success: true }
}

export async function addComment(ticketId: string, author: string, message: string) {
  const { perms } = await requireITManagerPerms()
  if (!perms.canTicket) return { error: 'No autorizado' }
  const sb = getSupabase()
  const { error } = await sb.from('ticket_comments').insert({ ticket_id: ticketId, author, message })
  if (error) return { error: error.message }
  await sb.from('tickets').update({ updated_at: new Date().toISOString() }).eq('id', ticketId)
  await revalidate()
  return { success: true }
}

// Alta pública desde el portal de Soporte: intencionalmente sin guard de rol
// (cualquier colaborador reporta una incidencia). Solo crea un ticket abierto.
export async function createTicketPublic(data: {
  title: string
  description: string
  type: TicketType
  priority: TicketPriority
  created_by: string
  sede: string
}) {
  const sb = getSupabase()
  const { data: ticket, error } = await sb
    .from('tickets')
    .insert({ ...data, status: 'abierto', notes: `Sede: ${data.sede}` })
    .select('number')
    .single()
  if (error) return { error: error.message }
  revalidatePath('/portales/soporte')
  await notifyITManagerChange()
  return { number: ticket.number }
}
