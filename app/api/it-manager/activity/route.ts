import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { getEmployeeActivity, getAssetActivity, getLicenseActivity } from '@/lib/it-manager/queries'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'
import { resolverContextoEmpresa, ErrorEmpresa } from '@/lib/empresas/guard'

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

  const { searchParams } = req.nextUrl
  const employeeId = searchParams.get('employeeId')
  const assetId    = searchParams.get('assetId')
  const licenseId  = searchParams.get('licenseId')

  const raw = Number(searchParams.get('limit'))
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 500) : 100

  if (employeeId) return NextResponse.json(await getEmployeeActivity(ambito, employeeId, limit))
  if (assetId)    return NextResponse.json(await getAssetActivity(ambito, assetId, limit))
  if (licenseId)  return NextResponse.json(await getLicenseActivity(ambito, licenseId, limit))

  return NextResponse.json({ error: 'Missing filter param' }, { status: 400 })
}
