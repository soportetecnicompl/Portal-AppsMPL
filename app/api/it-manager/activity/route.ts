import { NextRequest, NextResponse } from 'next/server'
import { getEmployeeActivity, getAssetActivity, getLicenseActivity } from '@/lib/it-manager/queries'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'

export async function GET(req: NextRequest) {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const { searchParams } = req.nextUrl
  const employeeId = searchParams.get('employeeId')
  const assetId    = searchParams.get('assetId')
  const licenseId  = searchParams.get('licenseId')

  const raw = Number(searchParams.get('limit'))
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 500) : 100

  if (employeeId) return NextResponse.json(await getEmployeeActivity(employeeId, limit))
  if (assetId)    return NextResponse.json(await getAssetActivity(assetId, limit))
  if (licenseId)  return NextResponse.json(await getLicenseActivity(licenseId, limit))

  return NextResponse.json({ error: 'Missing filter param' }, { status: 400 })
}
