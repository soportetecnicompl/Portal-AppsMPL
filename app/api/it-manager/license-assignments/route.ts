import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'
import { resolverContextoEmpresa, ErrorEmpresa } from '@/lib/empresas/guard'
import { clienteConAmbito } from '@/lib/empresas/cliente'

export async function GET(req: NextRequest) {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  // `ensureITManagerAccess` solo dice si tiene acceso al portal, no de qué empresa son las filas:
  // el ámbito se resuelve acá, igual que en catalogos/route.ts desde el Incremento 1.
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

  const { searchParams } = new URL(req.url)
  const licenseId = searchParams.get('licenseId')

  if (!licenseId) {
    return NextResponse.json({ error: 'licenseId required' }, { status: 400 })
  }

  const db = clienteConAmbito(ambito)
  const { data, error } = await db
    .tabla('license_assignments', 'employee_id')
    .eq('license_id', licenseId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data ?? [])
}
