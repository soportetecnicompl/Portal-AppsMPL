import { NextRequest, NextResponse } from 'next/server'
import { getTicketComments } from '@/lib/it-manager/ticket-queries'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'

export async function GET(req: NextRequest) {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const ticketId = req.nextUrl.searchParams.get('ticketId')
  if (!ticketId) return NextResponse.json({ error: 'ticketId requerido' }, { status: 400 })
  return NextResponse.json(await getTicketComments(ticketId))
}
