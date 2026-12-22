import Image from "next/image"
import Link from "next/link"
import { LayoutGrid } from "lucide-react"
import { auth, signOut } from "@/auth"
import { IsotipoMpl } from "@/components/logo-mpl"
import { Migaja } from "@/components/migaja"

/**
 * La barra superior de la plataforma: la MISMA en todos los módulos.
 *
 * Antes cada módulo tenía su marco: Seguros y Soporte esta barra, RRHH e IT Manager una barra
 * lateral a pantalla completa sin barra superior, y Administración una cabecera propia. Pasar de un
 * módulo a otro cambiaba todo, y la migaja vivía en dos lugares (aquí y repetida dentro de cada
 * página de RRHH). Ahora el marco es este y las pantallas solo ponen su contenido.
 *
 * Qué trae, de izquierda a derecha:
 *  - el lanzador de aplicaciones (rejilla): lleva al catálogo de módulos, estilo Odoo;
 *  - el isotipo y el nombre del portal;
 *  - la migaja, derivada de la ruta (`Migaja`);
 *  - a la derecha, la empresa activa (`selectorEmpresa`, solo en los módulos que la tienen), quién
 *    está dentro y la salida.
 *
 * Ocupa todo el ancho (el contenido de cada página se centra o no por su cuenta) y mide 56px, la
 * altura que descuentan los layouts de RRHH e IT Manager con su menú lateral.
 */
export async function Header({ selectorEmpresa }: { selectorEmpresa?: React.ReactNode } = {}) {
  const session = await auth()
  if (!session?.user) return null

  const { name, email, image } = session.user

  return (
    <header className="bg-ink-0 border-b border-brand-10 sticky top-0 z-20 shrink-0">
      <div className="px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/portales"
            aria-label="Todas las aplicaciones"
            title="Todas las aplicaciones"
            className="w-9 h-9 rounded-sm bg-accent-10 text-accent hover:bg-accent-20 transition-colors grid place-items-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden />
          </Link>
          <Link href="/portales" className="flex items-center gap-2 shrink-0 group">
            <IsotipoMpl className="w-7 h-7 text-brand" />
            <span className="font-bold text-brand-100 text-base tracking-tight hidden sm:inline">Portal MPL</span>
          </Link>
          <Migaja />
        </div>

        <div className="flex items-center gap-3 min-w-0">
          {selectorEmpresa}
          <div className="flex items-center gap-3 shrink-0">
            {image ? (
              <Image
                src={image}
                alt={name ?? "Usuario"}
                width={32}
                height={32}
                className="rounded-full ring-2 ring-accent-20"
              />
            ) : (
              <span className="w-8 h-8 rounded-full bg-accent-20 text-brand-100 text-xs font-bold grid place-items-center" aria-hidden>
                {(name ?? email ?? "?").slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="hidden lg:block leading-tight">
              <p className="text-sm font-semibold text-brand-100">{name}</p>
              <p className="text-xs text-ink-60">{email}</p>
            </div>
          </div>

          <form
            action={async () => {
              "use server"
              await signOut({ redirectTo: "/" })
            }}
          >
            <button
              type="submit"
              className="text-sm text-ink-60 hover:text-brand-100 px-3 py-1.5 rounded-sm hover:bg-accent-10 transition-colors cursor-pointer"
            >
              Cerrar sesión
            </button>
          </form>
        </div>
      </div>
    </header>
  )
}
