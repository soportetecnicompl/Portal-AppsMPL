import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { getSupabase } from '@/lib/supabase/server'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'
import { resolverContextoEmpresa } from '@/lib/empresas/guard'
import { aplicarAmbito } from '@/lib/empresas/ambito'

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

  // `ensureITManagerAccess` solo dice si tiene acceso al portal, no de qué empresa son las filas:
  // el ámbito se resuelve acá.
  const session = await auth()
  const email = session?.user?.email
  if (!email) return new Response('No autenticado', { status: 401 })
  const { ambito } = await resolverContextoEmpresa(email)

  const sb = getSupabase()

  let qEmpleados = sb.from('employees')
    .select('id,first_name,last_name,email,sede,dept,status')
    .eq('status', 'active')
  qEmpleados = aplicarAmbito(qEmpleados, ambito)

  // assets y licenses todavía no tienen empresa_id: los migra el Incremento 2 del multiempresa.
  // Filtrarlos acá haría fallar la consulta por una columna que no existe.
  const [empRes, astRes, licRes] = await Promise.all([
    qEmpleados.order('first_name'),
    sb.from('assets').select('id,brand,model,serie,type').order('brand'),
    sb.from('licenses').select('id,name,plan').order('name'),
  ])

  return NextResponse.json({
    employees: empRes.data ?? [],
    assets:    astRes.data ?? [],
    licenses:  licRes.data ?? [],
  })
}
