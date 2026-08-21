import { NextRequest, NextResponse } from 'next/server'
import { getSupabase } from '@/lib/supabase/server'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'

export async function GET(req: NextRequest) {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const licenseId = searchParams.get('licenseId')

  if (!licenseId) {
    return NextResponse.json({ error: 'licenseId required' }, { status: 400 })
  }

  const { data, error } = await getSupabase()
    .from('license_assignments')
    .select('employee_id')
    .eq('license_id', licenseId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data ?? [])
}
