import { NextResponse } from 'next/server'
import { getSupabase } from '@/lib/supabase/server'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'

/**
 * Catálogos mínimos para poblar los `<select>` de los modales de tickets. La
 * página de tickets cargaba empleados, equipos y licencias COMPLETOS en el
 * servidor solo para esto; aquí se piden al abrir el modal y con los campos
 * justos.
 */
export async function GET() {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const sb = getSupabase()
  const [empRes, astRes, licRes] = await Promise.all([
    sb.from('employees').select('id,first_name,last_name,email,sede,dept,status').eq('status', 'active').order('first_name'),
    sb.from('assets').select('id,brand,model,serie,type').order('brand'),
    sb.from('licenses').select('id,name,plan').order('name'),
  ])

  return NextResponse.json({
    employees: empRes.data ?? [],
    assets:    astRes.data ?? [],
    licenses:  licRes.data ?? [],
  })
}
