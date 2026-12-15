import { auth } from "@/auth"
import { redirect } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Lock } from "lucide-react"
import { Header } from "@/components/header"
import { PortalCard } from "@/components/portal-card"
import { GRUPO_SEGUROS, portalesDeSegurosVisibles, buscarPortalPorId, puedeVerSeguros } from "@/lib/portales"
import { getPortalUserByEmail } from "@/lib/portal-admin/queries"
import { getModulosDeshabilitados } from "@/lib/portal-admin/modulos-server"
import { ocultarTarjeta } from "@/lib/portal-admin/modulos"

export default async function SegurosPage({
  searchParams,
}: {
  searchParams: Promise<{ sin_acceso?: string }>
}) {
  const session = await auth()
  if (!session?.user?.email) redirect("/")

  const { sin_acceso } = await searchParams

  const portalUser = await getPortalUserByEmail(session.user.email)
  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const accessSet = new Set(portalUser?.access?.map(a => a.portal_id) ?? [])

  // Sin acceso a ninguno de los tres módulos no hay nada que mostrar aquí
  if (!puedeVerSeguros(accessSet, isSuperAdmin)) {
    redirect(`/portales?sin_acceso=${GRUPO_SEGUROS.id}`)
  }

  const deshabilitados = await getModulosDeshabilitados()
  // Seguros apagado desde Administración → Módulos: la pantalla no abre (sus tres módulos tampoco).
  if (deshabilitados.has(GRUPO_SEGUROS.id)) redirect(`/portales?deshabilitado=${GRUPO_SEGUROS.id}`)

  // Solo los módulos del usuario: los demás no se pintan bloqueados, no se pintan
  const visibles = portalesDeSegurosVisibles(accessSet, isSuperAdmin).filter(p => !ocultarTarjeta(p, deshabilitados))

  // Nombre del módulo bloqueado, cuando el guard de uno de los hijos rechaza al usuario
  const blockedPortal = sin_acceso
    ? buscarPortalPorId(sin_acceso)?.nombre ?? sin_acceso
    : null

  return (
    <>
      <Header />
      <main className="min-h-[calc(100vh-3.5rem)] bg-page">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

          {blockedPortal && (
            <div className="mb-6 bg-error-10 border border-error-100/20 rounded-sm px-5 py-3.5 flex items-center gap-3">
              <Lock className="w-5 h-5 text-error-150 flex-shrink-0" strokeWidth={2} aria-hidden />
              <div>
                <p className="text-sm font-semibold text-error-150">Sin acceso a {blockedPortal}</p>
                <p className="text-xs text-error-100 mt-0.5">No tienes permiso para acceder a este módulo. Contacta a un administrador.</p>
              </div>
            </div>
          )}

          <Link href="/portales" className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Volver a portales
          </Link>

          <div className="mb-8 mt-2">
            <h1 className="text-2xl font-bold text-brand-100">Seguros</h1>
            <p className="text-ink-60 mt-1 text-sm">Selecciona el módulo al que deseas acceder</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibles.map(portal => (
              <PortalCard key={portal.id} portal={portal} deshabilitado={deshabilitados.has(portal.id)} />
            ))}
          </div>

        </div>
      </main>
    </>
  )
}
