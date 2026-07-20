import { NextRequest, NextResponse } from 'next/server'
import { getTicketComments } from '@/lib/it-manager/ticket-queries'

export async function GET(req: NextRequest) {
  const ticketId = req.nextUrl.searchParams.get('ticketId')
  if (!ticketId) return NextResponse.json({ error: 'ticketId requerido' }, { status: 400 })
  return NextResponse.json(await getTicketComments(ticketId))
}
