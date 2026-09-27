import { NextRequest, NextResponse } from 'next/server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { getSupabase } from '@/lib/supabase/server'
import { tenantDeEmpresa } from '@/lib/google/tenants'
import { obtenerUsuario } from '@/lib/google/directorio'
import { asignacionesDeTenant } from '@/lib/google/licencias'
import { ultimoAccesoReal } from '@/lib/google/cruce'
import { aplicarAmbito, type Ambito } from '@/lib/empresas/ambito'

/**
 * El estado vivo de una cuenta. NADA se guarda: es una consulta en vivo.
 *
 * Por eso mismo la ficha del empleado no puede depender de esta respuesta para renderizar: el
 * componente carga después y muestra su propio error si Google no contesta.
 */
export async function GET(req: NextRequest) {
  let ambito: Ambito
  try {
    ({ ambito } = await requireITManagerPerms())
  } catch {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const employeeId = req.nextUrl.searchParams.get('employeeId')
  if (!employeeId) {
    return NextResponse.json({ error: 'Falta employeeId' }, { status: 400 })
  }

  const db = getSupabase()
  let q = db.from('employees').select('id,email,empresa_id')
  q = aplicarAmbito(q, ambito)
  const { data } = await q.eq('id', employeeId).maybeSingle()

  // `empresa_id` es nullable en esta tabla: un empleado sin empresa asignada no tiene tenant,
  // y eso NO es un error, es el mismo "no conectado" que una empresa sin Workspace.
  const empleado = data as { id: string; email: string; empresa_id: string | null } | null
  if (!empleado) return NextResponse.json({ error: 'Ese empleado no existe' }, { status: 404 })

  const tenant = empleado.empresa_id ? await tenantDeEmpresa(empleado.empresa_id) : null
  if (!tenant) return NextResponse.json({ conectado: false })

  const correo = empleado.email.trim().toLowerCase()
  if (!correo) {
    return NextResponse.json({ conectado: true, existe: false, dominio: tenant.dominio })
  }

  try {
    const cuenta = await obtenerUsuario(tenant, correo)
    if (!cuenta) {
      return NextResponse.json({ conectado: true, existe: false, dominio: tenant.dominio })
    }

    const licencias = await asignacionesDeTenant(tenant)

    return NextResponse.json({
      conectado: true,
      existe: true,
      dominio: tenant.dominio,
      correo: cuenta.primaryEmail,
      suspendido: cuenta.suspended,
      esAdmin: cuenta.isAdmin || cuenta.isDelegatedAdmin,
      tiene2FA: cuenta.isEnrolledIn2Sv,
      ultimoAcceso: ultimoAccesoReal(cuenta.lastLoginTime),
      ou: cuenta.orgUnitPath,
      licencia: licencias.get(correo) ?? null,
    })
  } catch (e) {
    // 502: el portal está bien, quien no contestó fue Google.
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
