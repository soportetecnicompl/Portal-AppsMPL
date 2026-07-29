import { auth } from "@/auth"
import { redirect } from "next/navigation"
import { Header } from "@/components/header"
import { PortalCard } from "@/components/portal-card"
import { portalesRaiz, GRUPO_SEGUROS, buscarPortalPorId, puedeVerSeguros } from "@/lib/portales"
import { getPortalUserByEmail } from "@/lib/portal-admin/queries"
import { Lock, Settings } from "lucide-react"
import Link from "next/link"

export default async function PortalesPage({
  searchParams,
}: {
  searchParams: Promise<{ sin_acceso?: string }>
}) {
  const session = await auth()
  if (!session?.user?.email) redirect("/")

  const { sin_acceso } = await searchParams

  const nombre = session.user.name?.split(" ")[0] ?? "Colaborador"
  const email  = session.user.email

  const portalUser = await getPortalUserByEmail(email)
  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const accessSet = new Set(portalUser?.access?.map(a => a.portal_id) ?? [])

  function canAccess(portalId: string) {
    return isSuperAdmin || accessSet.has(portalId)
  }

  // Nombre del portal bloqueado (si viene del redirect)
  const blockedPortal = sin_acceso
    ? buscarPortalPorId(sin_acceso)?.nombre ?? sin_acceso
    : null

  return (
    <>
      <Header />
      <main className="min-h-[calc(100vh-4rem)] bg-page">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

          {/* Mensaje de acceso denegado */}
          {blockedPortal && (
            <div className="mb-6 bg-error-10 border border-error-100/20 rounded-sm px-5 py-3.5 flex items-center gap-3">
              <Lock className="w-5 h-5 text-error-150 flex-shrink-0" strokeWidth={2} aria-hidden />
              <div>
                <p className="text-sm font-semibold text-error-150">Sin acceso a {blockedPortal}</p>
                <p className="text-xs text-error-100 mt-0.5">No tienes permiso para acceder a este portal. Contacta a un administrador.</p>
              </div>
            </div>
          )}

          <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-brand-100">Bienvenido, {nombre}</h1>
              <p className="text-ink-60 mt-1 text-sm">Selecciona el portal al que deseas acceder</p>
            </div>
            {isSuperAdmin && (
              <Link
                href="/portales/admin/usuarios"
                className="flex items-center gap-2 text-sm font-semibold text-brand-100 bg-ink-0 border border-brand-10 hover:border-brand-30 hover:shadow-4 px-4 py-2 rounded-sm transition-all"
              >
                <Settings className="w-4 h-4" strokeWidth={2} aria-hidden /> Administración
              </Link>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...portalesRaiz(), GRUPO_SEGUROS].map(portal => (
              <PortalCard
                key={portal.id}
                portal={portal}
                locked={
                  portal.id === GRUPO_SEGUROS.id
                    ? !puedeVerSeguros(accessSet, isSuperAdmin)
                    : !canAccess(portal.id)
                }
              />
            ))}
          </div>

          {!isSuperAdmin && accessSet.size === 0 && (
            <div className="mt-8 text-center bg-ink-0 border border-brand-10 rounded-md p-10">
              <Lock className="w-10 h-10 text-brand-30 mx-auto mb-3" strokeWidth={1.75} aria-hidden />
              <p className="text-brand-100 font-semibold">Sin acceso a portales</p>
              <p className="text-ink-40 text-sm mt-1">Contacta al administrador para solicitar acceso.</p>
              <a href="mailto:soportetecnico@mpl.hn" className="inline-block mt-4 text-sm text-brand hover:underline">
                soportetecnico@mpl.hn
              </a>
            </div>
          )}

          <p className="text-center text-xs text-ink-40 mt-12">
            ¿Necesitas acceso a otro sistema?{" "}
            <a href="mailto:soportetecnico@mpl.hn" className="text-brand hover:underline">
              Contacta a TI
            </a>
          </p>
        </div>
      </main>
    </>
  )
}
