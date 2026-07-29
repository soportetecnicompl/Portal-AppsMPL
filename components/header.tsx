import Image from "next/image"
import Link from "next/link"
import { LayoutGrid } from "lucide-react"
import { auth, signOut } from "@/auth"
import { Migaja } from "@/components/migaja"

export async function Header() {
  const session = await auth()
  if (!session?.user) return null

  const { name, email, image } = session.user

  return (
    <header className="bg-ink-0 border-b border-brand-10 sticky top-0 z-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <Link href="/portales" className="flex items-center gap-2.5 flex-shrink-0 group">
            <LayoutGrid className="w-6 h-6 text-brand" strokeWidth={2} aria-hidden />
            <span className="font-bold text-brand-100 text-lg tracking-tight group-hover:text-brand transition-colors">Portal MPL</span>
          </Link>
          <Migaja />
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3">
            {image && (
              <Image
                src={image}
                alt={name ?? "Usuario"}
                width={36}
                height={36}
                className="rounded-full ring-2 ring-brand-10"
              />
            )}
            <div className="hidden sm:block leading-tight">
              <p className="text-sm font-medium text-brand-100">{name}</p>
              <p className="text-xs text-ink-40">{email}</p>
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
              className="text-sm text-ink-60 hover:text-brand-100 px-3 py-1.5 rounded-sm hover:bg-brand-10 transition-colors cursor-pointer"
            >
              Cerrar sesión
            </button>
          </form>
        </div>
      </div>
    </header>
  )
}
