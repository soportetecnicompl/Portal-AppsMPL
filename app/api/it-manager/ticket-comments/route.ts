import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { getTicketComments } from '@/lib/it-manager/ticket-queries'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'
import { resolverContextoEmpresa, ErrorEmpresa } from '@/lib/empresas/guard'

export async function GET(req: NextRequest) {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  // `ensureITManagerAccess` solo dice si tiene acceso al portal, no de qué empresa son las filas:
  // el ámbito se resuelve acá, igual que en activity/route.ts y license-assignments/route.ts.
  const session = await auth()
  const email = session?.user?.email
  if (!email) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  let ambito
  try {
    ;({ ambito } = await resolverContextoEmpresa(email))
  } catch (err) {
    if (err instanceof ErrorEmpresa) {
      return NextResponse.json({ error: err.message }, { status: err.motivo === 'no_encontrado' ? 401 : 403 })
    }
    throw err
  }

  const ticketId = req.nextUrl.searchParams.get('ticketId')
  if (!ticketId) return NextResponse.json({ error: 'ticketId requerido' }, { status: 400 })
  return NextResponse.json(await getTicketComments(ambito, ticketId))
}
