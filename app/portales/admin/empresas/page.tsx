import { getEmpresas } from '@/lib/empresas/queries'
import { EmpresasView } from '@/components/portal-admin/empresas-view'

export default async function AdminEmpresasPage() {
  const empresas = await getEmpresas({ incluirInactivas: true })
  const activas = empresas.filter(e => e.activo).length

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Empresas del grupo</h1>
        <p className="text-sm text-ink-40 mt-0.5">
          {empresas.length} empresa{empresas.length !== 1 ? 's' : ''} · {activas} activa
          {activas !== 1 ? 's' : ''}
          {' — '}quién ve cuál se define en Usuarios y Roles
        </p>
      </div>
      <EmpresasView empresas={empresas} />
    </div>
  )
}
