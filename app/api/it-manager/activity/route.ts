import { NextRequest, NextResponse } from 'next/server'
import { getEmployeeActivity, getAssetActivity, getLicenseActivity } from '@/lib/it-manager/queries'

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl
  const employeeId = searchParams.get('employeeId')
  const assetId    = searchParams.get('assetId')
  const licenseId  = searchParams.get('licenseId')
  const limit      = parseInt(searchParams.get('limit') ?? '100')

  if (employeeId) return NextResponse.json(await getEmployeeActivity(employeeId, limit))
  if (assetId)    return NextResponse.json(await getAssetActivity(assetId, limit))
  if (licenseId)  return NextResponse.json(await getLicenseActivity(licenseId, limit))

  return NextResponse.json({ error: 'Missing filter param' }, { status: 400 })
}
