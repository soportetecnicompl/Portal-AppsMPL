import { FlaskConical } from "lucide-react"
import type { UsuarioPrueba } from "@/lib/auth/acceso-pruebas"

interface Props {
  /**
   * El resultado de `accesoPruebasActivo`, evaluado EN EL SERVIDOR por la página. Con false este
   * componente no devuelve nada: ni el título, ni la lista, ni un comentario en el HTML.
   */
  activo: boolean
  usuarios: readonly UsuarioPrueba[]
  /** Server action que inicia sesión con el correo del campo `email`. */
  accion: (formData: FormData) => void | Promise<void>
}

/**
 * La sección "Acceso de pruebas (solo local)" de la pantalla de entrada: un botón por usuario
 * ficticio. Sólo existe cuando el guard está encendido; ver `lib/auth/acceso-pruebas.ts`.
 *
 * Se ve distinta a propósito (borde punteado, color de advertencia): nadie debería confundirla
 * con una forma real de entrar.
 */
export function AccesoPruebas({ activo, usuarios, accion }: Props) {
  if (!activo) return null

  return (
    <section
      aria-labelledby="acceso-pruebas-titulo"
      className="mt-6 border-2 border-dashed border-warning-150/60 rounded-sm p-4 bg-warning-10"
    >
      <h2 id="acceso-pruebas-titulo" className="flex items-center gap-2 text-sm font-semibold text-ink-100">
        <FlaskConical className="w-4 h-4" strokeWidth={2} aria-hidden />
        Acceso de pruebas (solo local)
      </h2>
      <p className="text-xs text-ink-60 mt-1 mb-3">
        Usuarios ficticios contra la base local de Docker. Esto no existe en producción.
      </p>
      {/* Alto máximo y scroll propios: la pantalla de entrada no hace scroll y en una pantalla baja
          (~680px) los últimos botones quedaban fuera de alcance. El layout del login no se toca.
          tabIndex para poder llegar con el teclado a la zona con scroll. */}
      <ul
        aria-label="Usuarios de prueba"
        tabIndex={0}
        className="space-y-2 max-h-[30vh] overflow-y-auto overscroll-contain pr-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-60 rounded-sm"
      >
        {usuarios.map(u => (
          <li key={u.email}>
            <form action={accion}>
              <input type="hidden" name="email" value={u.email} />
              <button
                type="submit"
                className="w-full text-left border border-ink-10 rounded-sm px-3 py-2 hover:bg-ink-0 hover:border-ink-40 transition-colors cursor-pointer"
              >
                <span className="block text-sm font-medium text-ink-100">{u.nombre}</span>
                <span className="block text-xs text-ink-60">
                  {u.email} · {u.descripcion}
                </span>
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  )
}
