import { auth } from "@/auth"
import { redirect } from "next/navigation"
import { Header } from "@/components/header"
import { PortalCard } from "@/components/portal-card"
import { portales } from "@/lib/portales"
import { getPortalUserByEmail } from "@/lib/portal-admin/queries"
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
    ? portales.find(p => p.id === sin_acceso)?.nombre ?? sin_acceso
    : null

  return (
    <>
      <Header />
      <main className="min-h-[calc(100vh-4rem)] bg-gray-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

          {/* Mensaje de acceso denegado */}
          {blockedPortal && (
            <div className="mb-6 bg-red-50 border border-red-200 rounded-xl px-5 py-3.5 flex items-center gap-3">
              <span className="text-xl">🔒</span>
              <div>
                <p className="text-sm font-semibold text-red-800">Sin acceso a {blockedPortal}</p>
                <p className="text-xs text-red-600 mt-0.5">No tienes permiso para acceder a este portal. Contacta a un administrador.</p>
              </div>
            </div>
          )}

          <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Bienvenido, {nombre} 👋</h1>
              <p className="text-gray-500 mt-1 text-sm">Selecciona el portal al que deseas acceder</p>
            </div>
            {isSuperAdmin && (
              <Link
                href="/portales/admin/usuarios"
                className="flex items-center gap-2 text-sm font-semibold text-gray-600 bg-white border border-gray-200 hover:border-gray-300 hover:shadow-sm px-4 py-2 rounded-xl transition-all"
              >
                ⚙️ Administración
              </Link>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {portales.map(portal => (
              <PortalCard
                key={portal.id}
                portal={portal}
                locked={!canAccess(portal.id)}
              />
            ))}
          </div>

          {!isSuperAdmin && accessSet.size === 0 && (
            <div className="mt-8 text-center bg-white border border-gray-100 rounded-2xl p-10">
              <p className="text-4xl mb-3">🔒</p>
              <p className="text-gray-700 font-semibold">Sin acceso a portales</p>
              <p className="text-gray-400 text-sm mt-1">Contacta al administrador para solicitar acceso.</p>
              <a href="mailto:soportetecnico@mpl.hn" className="inline-block mt-4 text-sm text-blue-600 hover:underline">
                soportetecnico@mpl.hn
              </a>
            </div>
          )}

          <p className="text-center text-xs text-gray-400 mt-12">
            ¿Necesitas acceso a otro sistema?{" "}
            <a href="mailto:soportetecnico@mpl.hn" className="text-blue-500 hover:underline">
              Contacta a TI
            </a>
          </p>
        </div>
      </main>
    </>
  )
}
