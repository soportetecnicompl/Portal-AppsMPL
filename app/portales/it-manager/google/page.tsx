import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { puedeGoogle } from '@/lib/google/permisos'
import { tenantsDeEmpresas } from '@/lib/google/tenants'
import { listarUsuarios } from '@/lib/google/directorio'
import { cruzarCuentas, type EmpleadoCruce } from '@/lib/google/cruce'
import { getSupabase } from '@/lib/supabase/server'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import { HuerfanosView, type BloqueEmpresa } from '@/components/it-manager/google/huerfanos-view'

export const dynamic = 'force-dynamic'

export default async function GooglePage() {
  const { perms, ambito, empresas } = await requireITManagerPerms()

  if (!puedeGoogle(perms.role, 'ver')) {
    return <p className="p-6 text-sm text-ink-60">No tienes acceso a la información de Google Workspace.</p>
  }

  const empresaIds = ambito.tipo === 'una' ? [ambito.empresaId] : ambito.empresaIds
  const tenants = await tenantsDeEmpresas(empresaIds)
  const nombres = nombresDeEmpresa(empresas)
  const db = getSupabase()

  const bloques: BloqueEmpresa[] = []

  for (const tenant of tenants) {
    const nombre = nombres.get(tenant.empresa_id) ?? tenant.dominio

    // Cada tenant se resuelve por separado: uno que falle NO puede tumbar la página entera.
    try {
      const [cuentas, empleadosRes, esperadasRes] = await Promise.all([
        listarUsuarios(tenant),
        db.from('employees')
          .select('id,first_name,last_name,email,status,empresa_id')
          .eq('empresa_id', tenant.empresa_id),
        db.from('google_cuentas_esperadas').select('correo').eq('empresa_id', tenant.empresa_id),
      ])

      const empleados = (empleadosRes.data ?? []) as EmpleadoCruce[]
      const esperadas = ((esperadasRes.data ?? []) as { correo: string }[]).map(e => e.correo)

      bloques.push({
        empresaId: tenant.empresa_id,
        empresa: nombre,
        dominio: tenant.dominio,
        cruce: cruzarCuentas(cuentas, empleados, esperadas),
      })
    } catch (e) {
      bloques.push({
        empresaId: tenant.empresa_id,
        empresa: nombre,
        dominio: tenant.dominio,
        error: (e as Error).message,
      })
    }
  }

  return <HuerfanosView bloques={bloques} sinTenants={tenants.length === 0} />
}
