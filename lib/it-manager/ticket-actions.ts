'use server'
import { revalidatePath } from 'next/cache'
import { auth } from '@/auth'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import { falla } from './errores'
import { ticketCrearSchema, ticketEditarSchema, ticketPublicoSchema, comentarioSchema, idSchema, primerError } from './schemas'
import { debeNotificar, notificarTicket } from './notificaciones'
import type { TicketPriority } from './types'

export type Resultado = { error?: string; success?: true; number?: number }

const revalidate = async () => {
  revalidatePath('/portales/it-manager', 'layout')
  await notifyITManagerChange()
}

const NO_AUTORIZADO = { error: 'No tienes permiso para esta acción' }
const RUTA_TICKETS = '/portales/it-manager/tickets'

/**
 * Identidad de quien actúa, tomada de la sesión. Antes el autor de un
 * comentario y el `created_by` de un ticket se escribían a mano en un input:
 * fricción innecesaria y falsificable, con el usuario ya autenticado.
 */
async function identidad(): Promise<{ nombre: string; email: string } | null> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return null
  return { nombre: session?.user?.name?.trim() || email, email }
}

async function logTicket(
  actor: string,
  type: 'ticket_create' | 'ticket_update' | 'ticket_delete' | 'ticket_comment',
  description: string,
  employeeId?: string | null,
) {
  const { error } = await getSupabase().from('activity_log').insert({
    type, description, employee_id: employeeId ?? null, actor_email: actor,
  })
  if (error) console.error('[it-manager] no se pudo registrar la actividad del ticket', error.message)
}

export async function createTicket(input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const parsed = ticketCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const quien = await identidad()
  const sb = getSupabase()
  const { data: ticket, error } = await sb
    .from('tickets')
    .insert({
      ...parsed.data,
      status: 'abierto',
      created_by: quien?.nombre ?? email,
      created_by_email: email,
    })
    .select('number')
    .single()
  if (error) return falla(error, { porDefecto: 'No se pudo crear el ticket.' })

  await logTicket(email, 'ticket_create', `Ticket #${ticket.number} creado: ${parsed.data.title}`, parsed.data.employee_id)

  if (debeNotificar(parsed.data.priority, 'ticket_creado')) {
    await notificarTicket({
      evento: 'ticket_creado',
      numero: ticket.number,
      titulo: parsed.data.title,
      prioridad: parsed.data.priority,
      tipo: parsed.data.type,
      sede: '',
      reportado_por: quien?.nombre ?? email,
      url: RUTA_TICKETS,
    })
  }

  await revalidate()
  return { success: true, number: ticket.number }
}

export async function updateTicket(id: string, input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = ticketEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: antes } = await sb
    .from('tickets')
    .select('number,title,status,priority,type,employee_id')
    .eq('id', id)
    .single()
  if (!antes) return { error: 'El ticket indicado no existe.' }

  const update: Record<string, unknown> = { ...parsed.data, updated_at: new Date().toISOString() }
  if (parsed.data.status === 'resuelto') update.resolved_at = new Date().toISOString()
  if (parsed.data.status && parsed.data.status !== 'resuelto') update.resolved_at = null

  const { error } = await sb.from('tickets').update(update).eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo guardar el ticket.' })

  const detalle = parsed.data.status && parsed.data.status !== antes.status
    ? `Ticket #${antes.number} pasó de ${antes.status} a ${parsed.data.status}`
    : `Ticket #${antes.number} actualizado (${Object.keys(parsed.data).join(', ')})`
  await logTicket(email, 'ticket_update', detalle, antes.employee_id)

  if (parsed.data.status === 'escalado' && antes.status !== 'escalado') {
    await notificarTicket({
      evento: 'ticket_escalado',
      numero: antes.number,
      titulo: antes.title,
      prioridad: parsed.data.priority ?? antes.priority,
      tipo: antes.type,
      sede: '',
      reportado_por: email,
      url: RUTA_TICKETS,
    })
  }

  await revalidate()
  return { success: true }
}

export async function deleteTicket(id: string): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('tickets').select('number,title').eq('id', id).single()
  const { error } = await sb.from('tickets').delete().eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar el ticket.' })

  await logTicket(email, 'ticket_delete', `Ticket #${antes?.number ?? '?'} eliminado: ${antes?.title ?? id}`)
  await revalidate()
  return { success: true }
}

export async function addComment(input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const parsed = comentarioSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const quien = await identidad()
  const sb = getSupabase()
  const { error } = await sb.from('ticket_comments').insert({
    ticket_id: parsed.data.ticket_id,
    author: quien?.nombre ?? email,
    message: parsed.data.message,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo guardar el comentario.' })

  await sb.from('tickets').update({ updated_at: new Date().toISOString() }).eq('id', parsed.data.ticket_id)

  const { data: t } = await sb.from('tickets').select('number').eq('id', parsed.data.ticket_id).single()
  await logTicket(email, 'ticket_comment', `Comentario en el ticket #${t?.number ?? '?'}`)

  await revalidate()
  return { success: true }
}

/**
 * Alta desde /portales/soporte. Intencionalmente sin guard de rol: cualquier
 * colaborador reporta una incidencia. La ruta está detrás de la puerta de
 * autenticación de `proxy.ts`, así que sí exige sesión — y de ahí sale la
 * identidad, en vez de que el usuario escriba su nombre y correo a mano.
 */
export async function createTicketPublic(input: unknown): Promise<Resultado> {
  const quien = await identidad()
  if (!quien) return { error: 'Tu sesión expiró. Vuelve a iniciar sesión.' }

  const parsed = ticketPublicoSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const prioridad: TicketPriority = parsed.data.type === 'incidente' ? 'alta' : 'media'

  const sb = getSupabase()
  const { data: ticket, error } = await sb
    .from('tickets')
    .insert({
      title: parsed.data.title,
      description: parsed.data.description,
      type: parsed.data.type,
      priority: prioridad,
      status: 'abierto',
      created_by: quien.nombre,
      created_by_email: quien.email,
      notes: `Sede: ${parsed.data.sede}`,
    })
    .select('number')
    .single()
  if (error) return falla(error, { porDefecto: 'No se pudo enviar tu solicitud. Intenta de nuevo.' })

  await logTicket(quien.email, 'ticket_create', `Ticket #${ticket.number} reportado desde Soporte: ${parsed.data.title}`)

  if (debeNotificar(prioridad, 'ticket_creado')) {
    await notificarTicket({
      evento: 'ticket_creado',
      numero: ticket.number,
      titulo: parsed.data.title,
      prioridad,
      tipo: parsed.data.type,
      sede: parsed.data.sede,
      reportado_por: quien.nombre,
      url: RUTA_TICKETS,
    })
  }

  revalidatePath('/portales/soporte')
  await notifyITManagerChange()
  return { number: ticket.number }
}
