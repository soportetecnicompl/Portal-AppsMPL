import { auth } from "@/auth"
import { redirect } from "next/navigation"
import { Header } from "@/components/header"
import { PortalCard } from "@/components/portal-card"
import { portalesRaizVisibles, buscarPortalPorId } from "@/lib/portales"
import { getPortalUserByEmail } from "@/lib/portal-admin/queries"
import { ErrorBaseInaccesible } from "@/lib/portal-admin/lectura"
import { novedadesPorPortal } from "@/lib/portal-novedades"
import { getModulosDeshabilitados } from "@/lib/portal-admin/modulos-server"
import { avisoDeModuloDeshabilitado, ocultarTarjeta } from "@/lib/portal-admin/modulos"
import { Lock, Settings, ServerCrash } from "lucide-react"
import Link from "next/link"

export default async function PortalesPage({
  searchParams,
}: {
  searchParams: Promise<{ sin_acceso?: string; deshabilitado?: string }>
}) {
  const session = await auth()
  if (!session?.user?.email) redirect("/")

  const { sin_acceso, deshabilitado: idDeshabilitado } = await searchParams

  const nombre = session.user.name?.split(" ")[0] ?? "Colaborador"
  const email  = session.user.email

  // Se distingue "no tiene módulos" de "no se pudo preguntar". Son dos pantallas distintas porque
  // piden dos acciones distintas: pedirle acceso a un administrador, o esperar a que la base
  // vuelva. Antes las dos se veían como "Sin acceso a portales" — ver el bloque de
  // lib/portal-admin/lectura.ts, que cuenta el día que eso mandó a alguien al lugar equivocado.
  let portalUser: Awaited<ReturnType<typeof getPortalUserByEmail>> = null
  let baseInaccesible = false
  try {
    portalUser = await getPortalUserByEmail(email)
  } catch (e) {
    if (!(e instanceof ErrorBaseInaccesible)) throw e
    baseInaccesible = true
  }

  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const accessSet = new Set(portalUser?.access?.map(a => a.portal_id) ?? [])

  // Solo los módulos del usuario: los demás no se pintan bloqueados, no se pintan
  const visibles = portalesRaizVisibles(accessSet, isSuperAdmin)

  // Módulos deshabilitados desde Administración → Módulos. Nunca lanza: si no se puede leer, todos habilitados.
  const deshabilitados = await getModulosDeshabilitados()
  // Las novedades solo de los módulos que se van a pintar y están habilitados. Nunca lanza: un fallo cuenta 0.
  const novedades = baseInaccesible ? {} : await novedadesPorPortal(new Set(visibles.filter(p => !deshabilitados.has(p.id)).map(p => p.id)))
  // Un módulo apagado desde Administración → Módulos no se pinta.
  const tarjetas = visibles.filter(p => !ocultarTarjeta(p, deshabilitados))

  // Nombre del portal bloqueado (si viene del redirect de un guard, p. ej. por un enlace guardado)
  const blockedPortal = sin_acceso
    ? buscarPortalPorId(sin_acceso)?.nombre ?? sin_acceso
    : null

  return (
    <>
      <Header />
      <main className="min-h-[calc(100vh-3.5rem)] bg-page">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

          {idDeshabilitado && deshabilitados.has(idDeshabilitado) && (
            <div className="mb-6 bg-warning-10 border border-warning-100/20 rounded-sm px-5 py-3.5 flex items-center gap-3">
              <Lock className="w-5 h-5 text-warning-150 flex-shrink-0" strokeWidth={2} aria-hidden />
              <p className="text-sm font-semibold text-warning-150">
                {avisoDeModuloDeshabilitado(buscarPortalPorId(idDeshabilitado)?.nombre ?? idDeshabilitado)}
              </p>
            </div>
          )}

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

          {baseInaccesible ? (
            <div className="text-center bg-ink-0 border border-brand-10 rounded-md p-10">
              <ServerCrash className="w-10 h-10 text-error-100 mx-auto mb-3" strokeWidth={1.75} aria-hidden />
              <p className="text-brand-100 font-semibold">No se pudieron consultar tus accesos</p>
              <p className="text-ink-40 text-sm mt-1 max-w-md mx-auto">
                Esto no significa que hayas perdido permisos: la base de datos no respondió.
                Vuelve a cargar la página en un momento.
              </p>
              <p className="text-ink-40 text-xs mt-3">
                Si sigue igual, avisa a{" "}
                <a href="mailto:soportetecnico@mpl.hn" className="text-brand hover:underline">
                  soportetecnico@mpl.hn
                </a>
                : puede ser que el proyecto de Supabase esté en pausa.
              </p>
            </div>
          ) : tarjetas.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {tarjetas.map(portal => (
                <PortalCard key={portal.id} portal={portal} novedades={novedades[portal.id] ?? 0} deshabilitado={deshabilitados.has(portal.id)} />
              ))}
            </div>
          ) : (
            <div className="text-center bg-ink-0 border border-brand-10 rounded-md p-10">
              <Lock className="w-10 h-10 text-brand-30 mx-auto mb-3" strokeWidth={1.75} aria-hidden />
              <p className="text-brand-100 font-semibold">{visibles.length > 0 ? "Módulos deshabilitados por ahora" : "Sin acceso a portales"}</p>
              <p className="text-ink-40 text-sm mt-1">{visibles.length > 0 ? "Los módulos a los que tienes acceso están deshabilitados. Si los necesitas, consulta con el administrador." : "Contacta al administrador para solicitar acceso."}</p>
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
