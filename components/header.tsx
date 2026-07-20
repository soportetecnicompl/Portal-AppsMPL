import Image from "next/image"
import { auth, signOut } from "@/auth"

export async function Header() {
  const session = await auth()
  if (!session?.user) return null

  const { name, email, image } = session.user

  return (
    <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <span className="text-2xl">🏢</span>
          <span className="font-bold text-gray-900 text-lg tracking-tight">Portal MPL</span>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3">
            {image && (
              <Image
                src={image}
                alt={name ?? "Usuario"}
                width={36}
                height={36}
                className="rounded-full ring-2 ring-gray-100"
              />
            )}
            <div className="hidden sm:block leading-tight">
              <p className="text-sm font-medium text-gray-900">{name}</p>
              <p className="text-xs text-gray-400">{email}</p>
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
              className="text-sm text-gray-500 hover:text-gray-900 px-3 py-1.5 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
            >
              Cerrar sesión
            </button>
          </form>
        </div>
      </div>
    </header>
  )
}
