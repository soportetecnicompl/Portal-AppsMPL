'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  COOKIE_ESPACIO, hermanasDelGrupo, organizarMenu, valorDeEspacio, type Espacio,
} from '@/lib/rrhh/menu-espacios'
import type { OpcionesMenu } from '@/lib/rrhh/menu'
import type { TipoAlcance } from '@/lib/rrhh/alcance'

/** El espacio que dejó elegido el interruptor: en el cliente, la cookie; en el primer pintado, la que leyó el servidor. */
function espacioPreferido(inicial: Espacio): Espacio {
  if (typeof document === 'undefined') return inicial
  const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE_ESPACIO}=([^;]*)`))
  return m ? valorDeEspacio(decodeURIComponent(m[1])) : inicial
}

/**
 * Las pantallas hermanas del grupo del menú donde está la persona, arriba de la pantalla: para pasar de
 * Desempeño a Evaluaciones 360 o a Clima sin abrir el menú. Sale del mismo menú organizado que la barra
 * lateral (`organizarMenu`), con las mismas opciones, así que no ofrece nada que ese menú no tenga.
 * No se dibuja si el grupo tiene una sola pantalla.
 */
export function FranjaGrupo({
  alcance, opciones, espacioInicial,
}: {
  alcance: TipoAlcance
  opciones: OpcionesMenu
  espacioInicial: Espacio
}) {
  const pathname = usePathname()
  const franja = hermanasDelGrupo(
    pathname, organizarMenu(alcance, opciones), espacioPreferido(espacioInicial),
  )
  if (!franja) return null

  return (
    <nav aria-label={franja.titulo} className="px-4 sm:px-6 pt-4">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-60 mb-1.5">{franja.titulo}</p>
      <ul className="flex gap-1 overflow-x-auto rounded-md bg-brand-10 p-1 w-fit max-w-full">
        {franja.items.map(i => (
          <li key={i.href} className="shrink-0">
            <Link
              href={i.href}
              aria-current={i.activo ? 'page' : undefined}
              className={`flex items-center min-h-11 md:min-h-0 px-3 py-1.5 rounded-sm text-sm md:text-xs font-semibold transition-colors ${
                i.activo ? 'bg-ink-0 text-brand-100 shadow-2' : 'text-ink-60 hover:text-ink-100'
              }`}
            >
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
