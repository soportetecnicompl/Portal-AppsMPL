import type { Viewport } from 'next'
import { redirect } from 'next/navigation'
import { ErrorModuloDeshabilitado } from '@/lib/portal-admin/modulos-server'
import { AlertCircle, Users } from 'lucide-react'
import { miColaboradorId, requireRrhhPerms, ErrorRrhh } from '@/lib/rrhh/guard'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { PermisosProvider } from '@/components/rrhh/permisos-context'
import { RrhhSidebar } from '@/components/rrhh/sidebar'
import { FranjaGrupo } from '@/components/rrhh/franja-grupo'
import { BuscadorProvider, BotonBuscarEscritorio } from '@/components/rrhh/buscador'
import { Campana, NotificacionesProvider } from '@/components/rrhh/notificaciones'
import { contarPendientesDe } from '@/lib/rrhh/pendientes-server'
import { fechaEnHonduras } from '@/lib/fechas'
import { puedeAdministrarEvaluaciones, puedeGestionarFirmas, puedePedirTramites, puedeResolverTramites, puedeVerAnalitica, puedeVerResultadosPulse } from '@/lib/rrhh/permissions'
import { FranjaEmpresa } from '@/components/empresas/franja-empresa'
import { SelectorEmpresa } from '@/components/empresas/selector-empresa'
import { esGestorDePlantillas } from '@/lib/plantillas/gestores-server'
import { puedeGestionarPlantillas } from '@/lib/plantillas/permiso'
import { sidebarColapsado } from '@/lib/sidebar-cookie'
import { leerEspacio } from '@/lib/rrhh/espacio-cookie'
import { Header } from '@/components/header'

// El color de la barra del navegador en el celular (el --blue-100 de globals.css), solo en RRHH.
export const viewport: Viewport = { themeColor: '#11327b' }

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
 *
 * El menú era una barra horizontal de nueve enlaces y **sin ninguna vuelta al catálogo de
 * portales**: quien entraba a RRHH se quedaba adentro. Ahora es el mismo `PortalSidebar` contraíble
 * que usa IT Manager, y el enlace de vuelta vive en ese componente, donde ningún portal nuevo puede
 * olvidarlo.
 */
export default async function RrhhLayout({ children }: { children: React.ReactNode }) {
  let contexto
  try {
    contexto = await requireRrhhPerms()
  } catch (e) {
    if (e instanceof ErrorModuloDeshabilitado) redirect('/portales?deshabilitado=rrhh')
    if (e instanceof ErrorRrhh) {
      if (e.motivo === 'no_autenticado') redirect('/')
      if (e.motivo === 'sin_acceso') redirect('/portales?sin_acceso=rrhh')
      // 'sin_vinculo' y 'sin_empresas' son problemas de DATOS, no de permisos: redirigir por eso
      // manda a la persona a una pantalla que no explica nada.
      return <AvisoDeConfiguracion mensaje={e.message} />
    }
    throw e
  }

  const { perms, alcance, ambito, empresas, puedeVerConsolidado } = contexto
  // El número de la campana va en paralelo con el rol y la cookie del menú: no depende de ellos.
  // `contarPendientesDe` no lanza; el vínculo sí podría, y un contador que falla no puede tumbar
  // todo el portal: cuenta 0.
  const [dbRole, colapsado, espacio, contadorInicial, puedePlantillas] = await Promise.all([
    getPortalRoleByKey('rrhh', perms.role),
    sidebarColapsado(),
    leerEspacio(),
    miColaboradorId(contexto.email)
      .then(miId => contarPendientesDe(contexto, miId, fechaEnHonduras()))
      .catch((e: unknown) => {
        console.error('[campana] no se pudo calcular el contador:', e instanceof Error ? e.message : 'error desconocido')
        return 0
      }),
    // Plantillas: admin_rrhh siempre; el resto solo si está habilitado como gestor en TODAS las
    // empresas del ámbito. Si la consulta falla, no se muestra (la página lo vuelve a comprobar).
    perms.role === 'admin_rrhh'
      ? Promise.resolve(puedeGestionarPlantillas(perms.role, false))
      : esGestorDePlantillas(ambito, contexto.email)
          .then(g => puedeGestionarPlantillas(perms.role, g))
          .catch(() => false),
  ])
  const etiqueta = dbRole?.label ?? perms.role
  const color = dbRole ? (ROLE_COLORS[dbRole.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const esAdminTotal = perms.canCreate && perms.canEdit && perms.canDelete && perms.canPayroll

  return (
    <PermisosProvider perms={perms}>
      <BuscadorProvider>
      <NotificacionesProvider contadorInicial={contadorInicial}>
      <div className="flex flex-col h-dvh overflow-hidden bg-page">
        <Header selectorEmpresa={<SelectorEmpresa ambito={ambito} empresas={empresas} puedeVerConsolidado={puedeVerConsolidado} />} />
        <div className="flex flex-1 min-h-0">
        <RrhhSidebar alcance={alcance.tipo} puedeAnalitica={puedeVerAnalitica(perms.role)} puedePulse={puedeVerResultadosPulse(perms.role)} puedeTramites={puedeResolverTramites(perms.role)} puedeMisTramites={puedePedirTramites(perms.role)} puedeFirmas={puedeGestionarFirmas(perms.role)} puedeEvaluaciones={puedeAdministrarEvaluaciones(perms.role)} puedePlantillas={puedePlantillas} puedePasosProceso={perms.canEdit} colapsadoInicial={colapsado} espacioInicial={espacio} />
        <main className="flex-1 overflow-y-auto flex flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
          {/* Buscar y la campana, solo en el computador: en el celular los reemplaza la barra inferior. */}
          <div className="hidden md:flex justify-end items-center gap-2 px-6 pt-3">
            <BotonBuscarEscritorio />
            <Campana />
          </div>
          <FranjaEmpresa
            ambito={ambito}
            modulo="Recursos Humanos"
            etiquetaRol={esAdminTotal ? undefined : etiqueta}
            claseRol={esAdminTotal ? undefined : `${color.bg} ${color.text} ${color.border}`}
            detalle={
              !esAdminTotal && (
                <>
                  {' — '}{describirAlcance(alcance).toLowerCase()}
                  {!perms.canSeeCompensation && ', sin acceso a compensación'}
                </>
              )
            }
          />
          <FranjaGrupo
            alcance={alcance.tipo}
            opciones={{ analitica: puedeVerAnalitica(perms.role), pulse: puedeVerResultadosPulse(perms.role), tramites: puedeResolverTramites(perms.role), misTramites: puedePedirTramites(perms.role), evaluaciones: puedeAdministrarEvaluaciones(perms.role), firmas: puedeGestionarFirmas(perms.role), plantillas: puedePlantillas, pasosProceso: perms.canEdit }}
            espacioInicial={espacio}
          />
          {children}
        </main>
        </div>
      </div>
      </NotificacionesProvider>
      </BuscadorProvider>
    </PermisosProvider>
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
