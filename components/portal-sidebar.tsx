'use client'
import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowLeft, PanelLeftClose, PanelLeftOpen, type LucideIcon } from 'lucide-react'

/**
 * El menú lateral contraíble de los portales de panel (IT Manager y RRHH).
 *
 * ── Por qué es compartido y no uno por portal ──
 * IT Manager tenía sidebar y RRHH una barra horizontal, así que moverse entre los dos obligaba a
 * buscar el menú en otro lado cada vez. Y RRHH no tenía NINGUNA forma de volver al catálogo de
 * portales: el enlace de vuelta vive acá, así que agregar un portal nuevo no puede olvidarlo.
 *
 * ── El estado contraído se recuerda en una COOKIE, y por eso no parpadea ──
 * Antes vivía en `localStorage`, y eso costaba un parpadeo en cada primera carga: el servidor no
 * tiene `localStorage`, así que renderizaba expandido y el cliente lo corregía después de montar.
 * Leerlo antes del primer render no era una opción — el HTML del servidor y el del cliente no
 * coincidirían y React descarta el árbol por error de hidratación.
 *
 * Una cookie sí viaja en la petición, así que el SERVIDOR ya sabe si el menú va contraído y lo
 * renderiza así de entrada. El estado inicial entra por prop (`colapsadoInicial`), y el primer
 * render del cliente coincide con el del servidor por construcción.
 *
 * UNA cookie para todos los portales: quien contrae el menú lo contrae porque quiere pantalla, no
 * porque quiera pantalla sólo en RRHH.
 *
 * Es una preferencia de interfaz, no una credencial: `SameSite=Lax` y sin `Secure` para que
 * funcione igual en desarrollo. No lleva nada que identifique a nadie — es un '1' o un '0'.
 */

export interface ItemMenu {
  label: string
  href: string
  icon: LucideIcon
}

export interface SeccionMenu {
  title: string
  items: ItemMenu[]
}

/** El nombre de la cookie. Se exporta porque los layouts la LEEN en el servidor. */
export const COOKIE_SIDEBAR = 'mpl_sidebar'

const UN_ANIO = 60 * 60 * 24 * 365

function guardarPreferencia(colapsado: boolean) {
  // `path=/` para que valga en los dos portales; sin él la cookie quedaría atada a la ruta actual y
  // contraer en RRHH no se notaría en IT Manager.
  document.cookie =
    `${COOKIE_SIDEBAR}=${colapsado ? '1' : '0'}; path=/; max-age=${UN_ANIO}; samesite=lax`
}

interface Props {
  /** El nombre del portal, arriba. */
  titulo: string
  secciones: SeccionMenu[]
  /**
   * La ruta raíz del portal. Se usa para el caso especial del enlace activo: una raíz coincide con
   * TODAS sus subrutas por prefijo, así que sólo se marca activa cuando la ruta es exactamente ella.
   */
  raiz: string
  /**
   * Cómo arranca el menú, leído de la cookie EN EL SERVIDOR. Es lo que elimina el parpadeo: el
   * primer render del cliente coincide con el del servidor porque los dos parten de este valor.
   */
  colapsadoInicial?: boolean
}

export function PortalSidebar({ titulo, secciones, raiz, colapsadoInicial = false }: Props) {
  const pathname = usePathname()
  const [colapsado, setColapsado] = useState(colapsadoInicial)

  function alternar() {
    const siguiente = !colapsado
    setColapsado(siguiente)
    guardarPreferencia(siguiente)
  }

  /**
   * El enlace activo: UNO, el más específico que cubra la ruta.
   *
   * Dos reglas, y las dos salieron de una prueba que falló:
   *
   *  - La raíz del portal sólo coincide con la ruta EXACTA. Es prefijo de todas sus subrutas, así
   *    que sin esto quedaría marcada en las nueve pantallas.
   *  - Entre varios que coincidan gana el de href más largo. '/vacaciones' es prefijo de
   *    '/vacaciones/calendario', y en el calendario quedaban marcados los dos: en una lista plana,
   *    donde son hermanos y no padre e hijo, eso se lee como un error de la pantalla. Y
   *    `aria-current="page"` señala LA página actual, en singular.
   */
  const activo = secciones
    .flatMap(s => s.items)
    .filter(item =>
      item.href === raiz
        ? pathname === item.href
        : pathname === item.href || pathname.startsWith(`${item.href}/`),
    )
    .reduce<string | null>((mejor, item) => (
      mejor === null || item.href.length > mejor.length ? item.href : mejor
    ), null)

  // La transición ya no necesita esperar a que monte: el menú nace en su ancho correcto, así que
  // animar de entrada no puede ocurrir. Lo que anima es el clic en el botón.
  const ancho = colapsado ? 'w-[60px] min-w-[60px]' : 'w-[220px] min-w-[220px]'

  return (
    <aside
      className={`${ancho} transition-[width,min-width] duration-200 bg-ink-0 border-r border-brand-10 flex flex-col overflow-y-auto overflow-x-hidden`}
      aria-label={`Secciones de ${titulo}`}
    >
      <div className={`flex items-center gap-2.5 py-[18px] border-b border-brand-10 ${colapsado ? 'px-3 justify-center' : 'px-4'}`}>
        <div className="w-8 h-8 bg-brand-hover rounded-sm flex items-center justify-center text-ink-0 font-extrabold text-[13px] shrink-0">
          MPL
        </div>
        {!colapsado && (
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-brand-100 leading-none truncate">{titulo}</div>
            <div className="text-[11px] text-ink-60 mt-0.5">Grupo MPL</div>
          </div>
        )}
      </div>

      <nav className="flex-1 py-2">
        {secciones.map(seccion => (
          <div key={seccion.title}>
            {/*
              El título de sección desaparece contraído en vez de encogerse: un rótulo de tres
              letras cortado no dice nada y ocupa el alto de una fila. La separación la da el
              borde de arriba del grupo.
            */}
            {colapsado ? (
              <div className="mx-2 mt-3 mb-1 border-t border-brand-10 first:border-t-0 first:mt-1" />
            ) : (
              <p className="px-4 pt-3 pb-1 text-[10px] font-bold text-ink-60 uppercase tracking-widest">
                {seccion.title}
              </p>
            )}

            {seccion.items.map(item => {
              const esActivo = item.href === activo
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={esActivo ? 'page' : undefined}
                  // Contraído el texto no está, así que el nombre accesible tiene que venir de
                  // otra parte o el enlace queda sin nombre para un lector de pantalla.
                  aria-label={colapsado ? item.label : undefined}
                  title={colapsado ? item.label : undefined}
                  className={`flex items-center gap-2.5 mx-2 px-3 py-2 rounded-sm text-[13px] font-medium transition-colors ${
                    colapsado ? 'justify-center' : ''
                  } ${
                    esActivo
                      ? 'bg-brand-10 text-brand font-semibold'
                      : 'text-ink-60 hover:bg-page hover:text-brand-100'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} aria-hidden />
                  {!colapsado && <span className="truncate">{item.label}</span>}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      <div className={`border-t border-brand-10 py-3 flex flex-col gap-2.5 ${colapsado ? 'px-3 items-center' : 'px-4'}`}>
        {/*
          La vuelta al catálogo de portales. Va en el componente compartido y no en cada layout
          justamente porque RRHH se quedó sin ella: acá no se puede olvidar.
        */}
        <Link
          href="/portales"
          aria-label={colapsado ? 'Volver al portal' : undefined}
          title={colapsado ? 'Volver al portal' : undefined}
          className="flex items-center gap-2 text-[12px] text-ink-60 hover:text-brand transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {!colapsado && 'Volver al portal'}
        </Link>

        <button
          type="button"
          onClick={alternar}
          aria-expanded={!colapsado}
          aria-label={colapsado ? 'Expandir el menú' : 'Contraer el menú'}
          title={colapsado ? 'Expandir el menú' : 'Contraer el menú'}
          className="flex items-center gap-2 text-[12px] text-ink-40 hover:text-brand transition-colors"
        >
          {colapsado
            ? <PanelLeftOpen className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
            : <PanelLeftClose className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />}
          {!colapsado && 'Contraer'}
        </button>
      </div>
    </aside>
  )
}
