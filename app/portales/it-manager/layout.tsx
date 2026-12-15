import { redirect } from 'next/navigation'
import { ErrorModuloDeshabilitado } from '@/lib/portal-admin/modulos-server'
import { AlertCircle, Lock } from 'lucide-react'
import { ITManagerSidebar } from '@/components/it-manager/sidebar'
import { sidebarColapsado } from '@/lib/sidebar-cookie'
import { Header } from '@/components/header'
import { RealtimeProvider } from '@/components/it-manager/realtime-provider'
import { PermissionProvider } from '@/components/it-manager/permission-context'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { ErrorEmpresa } from '@/lib/empresas/guard'
import { FranjaEmpresa } from '@/components/empresas/franja-empresa'
import { SelectorEmpresa } from '@/components/empresas/selector-empresa'
import type { Perms } from '@/lib/it-manager/permissions'
import type { PortalRoleDB } from '@/lib/portal-admin/types'
import type { Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'

export default async function ITManagerLayout({ children }: { children: React.ReactNode }) {
  // Antes este layout reimplementaba la resolución de permisos del guard: dos
  // copias de la misma lógica que podían divergir.
  let perms: Perms
  let rolDB: PortalRoleDB | null
  let ambito: Ambito
  let empresas: Empresa[]
  let puedeVerConsolidado: boolean
  try {
    const datos = await requireITManagerPerms()
    perms = datos.perms
    rolDB = datos.rolDB
    ambito = datos.ambito
    empresas = datos.empresas
    puedeVerConsolidado = datos.puedeVerConsolidado
  } catch (e) {
    if (e instanceof ErrorModuloDeshabilitado) redirect('/portales?deshabilitado=it-manager')
    // 'sin_empresas' es un problema de DATOS (un usuario del portal sin ninguna empresa asignada),
    // no de permisos: redirigir por eso mandaría a la persona a una pantalla que no explica nada.
    // Acá no hay un `ErrorITManager` con motivos propio, así que el error de empresas viaja tal
    // cual y su mensaje ya dice qué hacer.
    if (e instanceof ErrorEmpresa && e.motivo === 'sin_empresas') {
      return <AvisoDeConfiguracion mensaje={e.message} />
    }
    // Sin sesión lo atajó ya la puerta de `proxy.ts`; aquí el caso real es una
    // sesión válida sin acceso a este portal.
    redirect('/portales?sin_acceso=it-manager')
  }

  // IT Manager arranca contraído (solo íconos) hasta que la persona elija: sus pantallas son listas anchas.
  const colapsado = await sidebarColapsado(true)
  const isFullAdmin = perms.canCreate && perms.canEdit && perms.canDelete && perms.canTicket
  const bannerLabel = rolDB?.label ?? perms.role
  const bannerColor = rolDB ? (ROLE_COLORS[rolDB.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const bannerDesc = perms.canDelete
    ? 'sin límites de permisos'
    : perms.canCreate
    ? 'sin permisos para eliminar registros'
    : 'solo lectura, sin modificaciones'

  return (
    <PermissionProvider perms={perms}>
      <div className="flex flex-col h-screen overflow-hidden bg-page">
        <Header selectorEmpresa={<SelectorEmpresa ambito={ambito} empresas={empresas} puedeVerConsolidado={puedeVerConsolidado} />} />
        <div className="flex flex-1 min-h-0">
        <ITManagerSidebar colapsadoInicial={colapsado} />
        <RealtimeProvider>
          <main className="flex-1 overflow-y-auto flex flex-col">
            <FranjaEmpresa
              ambito={ambito}
              modulo="IT Manager"
            />
            {!isFullAdmin && (
              <div className={`flex-shrink-0 flex items-center gap-2 px-5 py-2 text-xs font-medium border-b ${bannerColor.bg} ${bannerColor.text} ${bannerColor.border}`}>
                <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
                <span>Estás viendo IT Manager como <strong>{bannerLabel}</strong> — {bannerDesc}</span>
              </div>
            )}
            {children}
          </main>
        </RealtimeProvider>
        </div>
      </div>
    </PermissionProvider>
  )
}

/** Configuración incompleta: el usuario del portal no tiene ninguna empresa asignada. */
function AvisoDeConfiguracion({ mensaje }: { mensaje: string }) {
  return (
    <div className="min-h-screen bg-page flex items-center justify-center p-6">
      <div className="max-w-lg bg-ink-0 border border-warning-150/25 rounded-md p-6 shadow-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <div>
            <h1 className="text-subtitle text-brand-100 mb-1.5">Falta asignarte una empresa</h1>
            <p className="text-sm text-ink-60 leading-relaxed">{mensaje}</p>
          </div>
        </div>
      </div>
    </div>
  )
}
