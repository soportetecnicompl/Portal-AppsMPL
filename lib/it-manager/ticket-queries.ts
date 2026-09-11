import { ambitoUna, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { empresaDelSolicitante } from '@/lib/empresas/guard'
import type { Ticket, TicketComment } from './types'

export async function getTickets(ambito: Ambito) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('tickets', '*, employee:employees(id,first_name,last_name,email,sede,dept), asset:assets(id,brand,model,type), license:licenses(id,name,plan)')
    .order('created_at', { ascending: false })
  return (data ?? []) as Ticket[]
}

export async function getTicketComments(ambito: Ambito, ticketId: string) {
  const db = clienteConAmbito(ambito)
  const { data } = await db
    .tabla('ticket_comments', '*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true })
  return (data ?? []) as TicketComment[]
}

/**
 * Tickets reportados por una persona, para la vista "mis solicitudes" de Soporte.
 *
 * Sin ámbito propio: quien reporta no necesariamente es usuario del portal de IT Manager. Se
 * resuelve la empresa desde el padrón por correo (mismo camino que `createTicketPublic`) y se
 * arma un ámbito de una sola empresa — la SUYA, no la del portal—. El `.eq('created_by_email', …)`
 * ya acota a sus propios tickets; el ámbito es una segunda capa, consistente con el resto del
 * módulo, no la que hace el trabajo acá.
 */
export async function getTicketsDeUsuario(email: string): Promise<Ticket[]> {
  const empresaId = await empresaDelSolicitante(email)
  if (!empresaId) return []

  const db = clienteConAmbito(ambitoUna(empresaId))
  const { data } = await db
    .tabla('tickets', '*, employee:employees(id,first_name,last_name,email,sede,dept), asset:assets(id,brand,model,type), license:licenses(id,name,plan)')
    .eq('created_by_email', email.toLowerCase())
    .order('created_at', { ascending: false })
  return (data ?? []) as Ticket[]
}
