import { getSupabase } from '@/lib/supabase/server'
import type { Ticket, TicketComment } from './types'

export async function getTickets() {
  const { data } = await getSupabase()
    .from('tickets')
    .select('*, employee:employees(id,first_name,last_name,email,sede,dept), asset:assets(id,brand,model,type), license:licenses(id,name,plan)')
    .order('created_at', { ascending: false })
  return (data ?? []) as Ticket[]
}

export async function getTicketComments(ticketId: string) {
  const { data } = await getSupabase()
    .from('ticket_comments')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true })
  return (data ?? []) as TicketComment[]
}

/** Tickets reportados por una persona, para la vista "mis solicitudes" de Soporte. */
export async function getTicketsDeUsuario(email: string): Promise<Ticket[]> {
  const { data } = await getSupabase()
    .from('tickets')
    .select('*, employee:employees(id,first_name,last_name,email,sede,dept), asset:assets(id,brand,model,type), license:licenses(id,name,plan)')
    .eq('created_by_email', email.toLowerCase())
    .order('created_at', { ascending: false })
  return (data ?? []) as Ticket[]
}
