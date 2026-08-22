import Link from 'next/link'
import { redirect } from 'next/navigation'
import { CalendarDays, CalendarRange, ClipboardList, FolderTree, HeartPulse, Lock, Network, UserCheck, Users, Workflow, AlertCircle } from 'lucide-react'
import { requireRrhhPerms, ErrorRrhh } from '@/lib/rrhh/guard'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { PermisosProvider } from '@/components/rrhh/permisos-context'

/**
 * Guard del árbol de rutas de RRHH. Molde de app/portales/it-manager/layout.tsx, con dos
 * diferencias:
 *
 *  - Distingue los motivos de `ErrorRrhh`. 'sin_acceso' es el caso normal y redirige al catálogo
 *    de portales; 'sin_vinculo' es un problema de DATOS (un usuario del portal que no tiene fila
 *    en employees con el mismo correo) y redirigir por eso mandaría a la persona a una pantalla
 *    que no explica nada. Se muestra en su lugar, con el correo, para que se pueda arreglar.
 *  - La franja de rol dice también el ALCANCE. Una jefatura y un analista pueden tener el mismo
 *    color de franja y ver conjuntos de personas completamente distintos: decirlo evita que
 *    alguien crea que "no hay datos" cuando lo que pasa es que su alcance es su propio equipo.
 */
export default async function RrhhLayout({ children }: { children: React.ReactNode }) {
  let contexto
  try {
    contexto = await requireRrhhPerms()
  } catch (e) {
    if (e instanceof ErrorRrhh) {
      if (e.motivo === 'no_autenticado') redirect('/')
      if (e.motivo === 'sin_acceso') redirect('/portales?sin_acceso=rrhh')
      return <AvisoDeConfiguracion mensaje={e.message} />
    }
    throw e
  }

  const { perms, alcance } = contexto
  const dbRole = await getPortalRoleByKey('rrhh', perms.role)
  const etiqueta = dbRole?.label ?? perms.role
  const color = dbRole ? (ROLE_COLORS[dbRole.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const esAdminTotal = perms.canCreate && perms.canEdit && perms.canDelete && perms.canPayroll

  return (
    <PermisosProvider perms={perms}>
      <div className="flex h-screen overflow-hidden bg-page">
        <main className="flex-1 overflow-y-auto flex flex-col">
          {!esAdminTotal && (
            <div className={`flex-shrink-0 flex items-center gap-2 px-5 py-2 text-xs font-medium border-b ${color.bg} ${color.text} ${color.border}`}>
              <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
              <span>
                Estás viendo Recursos Humanos como <strong>{etiqueta}</strong>
                {' — '}{describirAlcance(alcance).toLowerCase()}
                {!perms.canSeeCompensation && ', sin acceso a compensación'}
              </span>
            </div>
          )}
          <nav className="flex-shrink-0 flex items-center gap-1 px-5 py-2 border-b border-brand-10 bg-ink-0" aria-label="Secciones de Recursos Humanos">
            <Enlace href="/portales/rrhh/colaboradores" Icon={Users} label="Colaboradores" />
            <Enlace href="/portales/rrhh/vacaciones" Icon={CalendarDays} label="Vacaciones" />
            <Enlace href="/portales/rrhh/vacaciones/calendario" Icon={CalendarRange} label="Calendario" />
            <Enlace href="/portales/rrhh/mis-vacaciones" Icon={UserCheck} label="Mis vacaciones" />
            <Enlace href="/portales/rrhh/procesos" Icon={Workflow} label="Altas y bajas" />
            <Enlace href="/portales/rrhh/incapacidades" Icon={HeartPulse} label="Incapacidades" />
            <Enlace href="/portales/rrhh/desempeno" Icon={ClipboardList} label="Desempeño" />
            <Enlace href="/portales/rrhh/organigrama" Icon={Network} label="Organigrama" />
            <Enlace href="/portales/rrhh" Icon={FolderTree} label="Catálogos" />
          </nav>
          {children}
        </main>
      </div>
    </PermisosProvider>
  )
}

function Enlace({ href, Icon, label }: { href: string; Icon: typeof Users; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm font-medium text-ink-60 hover:text-brand-100 hover:bg-brand-10/50 transition-colors"
    >
      <Icon className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
      {label}
    </Link>
  )
}

/** Configuración incompleta: el usuario tiene acceso pero no está vinculado a un colaborador. */
function AvisoDeConfiguracion({ mensaje }: { mensaje: string }) {
  return (
    <div className="min-h-screen bg-page flex items-center justify-center p-6">
      <div className="max-w-lg bg-ink-0 border border-warning-150/25 rounded-md p-6 shadow-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <div>
            <h1 className="text-subtitle text-brand-100 mb-1.5 flex items-center gap-2">
              <Users className="w-4 h-4" strokeWidth={2} aria-hidden />
              Falta vincular tu usuario
            </h1>
            <p className="text-sm text-ink-60 leading-relaxed">{mensaje}</p>
            <p className="text-xs text-ink-40 mt-3 leading-relaxed">
              Un administrador tiene que crear el colaborador con ese mismo correo, o cambiar tu
              rol a uno que no dependa del vínculo.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
