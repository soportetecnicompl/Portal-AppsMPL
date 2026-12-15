'use client'
import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowLeft, ChevronDown, PanelLeftClose, PanelLeftOpen, Users, type LucideIcon } from 'lucide-react'
import { guardarPreferencia } from '@/components/portal-sidebar'
import {
  COOKIE_ESPACIO, grupoActivo, hrefActivo,
  type Espacio, type GrupoMenuRrhh, type MenuOrganizado,
} from '@/lib/rrhh/menu-espacios'

/**
 * El menú de RRHH: dos espacios (Mi espacio / Administrar RRHH) y, dentro de cada uno, grupos que se
 * abren de a uno (acordeón). Sustituye a `PortalSidebar` solo en RRHH; IT Manager y Admin siguen con el suyo.
 *
 * Qué entradas hay, y cómo se llaman, lo decide `organizarMenu` (módulo puro, con tests): este
 * componente solo las pinta. Tampoco decide el espacio: lo recibe (`espacio`) para que la barra
 * inferior del celular y este menú siempre muestren el mismo.
 *
 * Contraído a iconos no hay grupos: se ven las entradas del espacio activo en lista plana, como
 * siempre, y cada enlace conserva su nombre accesible.
 */

const UN_ANIO = 60 * 60 * 24 * 365
const INICIO_MI_ESPACIO = '/portales/rrhh/inicio'

/** Recuerda el espacio elegido. Preferencia de interfaz, no credencial: `SameSite=Lax`, sin datos de nadie. */
function guardarEspacio(espacio: Espacio) {
  document.cookie = `${COOKIE_ESPACIO}=${espacio}; path=/; max-age=${UN_ANIO}; samesite=lax`
}

/**
 * Los dos botones que cambian de espacio. Son ENLACES a la portada de cada espacio: elegir uno
 * lleva allí. Se exporta porque el panel Menú del celular lo reutiliza.
 */
export function InterruptorEspacio({
  espacio, homeAdministrar, onElegir, textoAdministrar = 'Administrar',
}: {
  espacio: Espacio
  homeAdministrar: string
  onElegir: (e: Espacio) => void
  /** El nombre del segundo espacio; para una jefatura es «Mi equipo». */
  textoAdministrar?: string
}) {
  const opciones: { id: Espacio; texto: string; href: string }[] = [
    { id: 'mi-espacio', texto: 'Mi espacio', href: INICIO_MI_ESPACIO },
    { id: 'administrar', texto: textoAdministrar, href: homeAdministrar },
  ]
  return (
    <div className="flex bg-ink-10 rounded-md p-0.5 gap-0.5">
      {opciones.map(o => {
        const activo = o.id === espacio
        return (
          <Link
            key={o.id}
            href={o.href}
            aria-current={activo ? 'true' : undefined}
            onClick={() => { guardarEspacio(o.id); onElegir(o.id) }}
            className={`flex-1 text-center rounded-sm px-2 py-1.5 text-[12px] font-semibold transition-colors ${
              activo ? 'bg-accent text-ink-0' : 'text-ink-60 hover:text-brand-100'
            }`}
          >
            {o.texto}
          </Link>
        )
      })}
    </div>
  )
}

interface Props {
  menu: MenuOrganizado
  /** Iconos por `clave` de entrada y por `id` de grupo. Uno que falte cae en uno genérico. */
  iconos: Record<string, LucideIcon>
  espacio: Espacio
  onElegirEspacio: (e: Espacio) => void
  /** A dónde lleva «Administrar» (la portada del rol). */
  homeAdministrar: string
  /** Cómo se llama el segundo espacio (`nombreEspacioAdministrar`). */
  textoAdministrar?: string
  colapsadoInicial: boolean
}

export function MenuAcordeonRrhh({ menu, iconos, espacio, onElegirEspacio, homeAdministrar, textoAdministrar = 'Administrar', colapsadoInicial }: Props) {
  const pathname = usePathname()
  const [colapsado, setColapsado] = useState(colapsadoInicial)

  const grupos = (espacio === 'administrar' && menu.administrar) ? menu.administrar : menu.miEspacio
  const activo = hrefActivo(pathname, grupos)

  // Un grupo abierto a la vez; arranca el de la ruta. Cuando la ruta cambia, se vuelve a abrir el de
  // la ruta nueva (mismo patrón que la barra inferior: estado derivado, sin efecto).
  const [rutaVista, setRutaVista] = useState(pathname)
  const [abierto, setAbierto] = useState<string | null>(() => grupoActivo(pathname, grupos))
  if (rutaVista !== pathname) {
    setRutaVista(pathname)
    setAbierto(grupoActivo(pathname, grupos))
  }
  const abiertoAhora = grupos.some(g => g.id === abierto) ? abierto : null

  function alternar() {
    const siguiente = !colapsado
    setColapsado(siguiente)
    guardarPreferencia(siguiente)
  }

  const Icono = (clave: string): LucideIcon => iconos[clave] ?? Users
  const ancho = colapsado ? 'w-[60px] min-w-[60px]' : 'w-[220px] min-w-[220px]'
  const claseEnlace = (esActivo: boolean, plano: boolean) =>
    `flex items-center gap-2.5 mx-2 px-3 py-2 rounded-sm text-[13px] font-medium transition-colors ${plano ? 'justify-center' : ''} ${
      esActivo ? 'bg-accent-10 text-accent font-semibold' : 'text-ink-60 hover:bg-page hover:text-brand-100'
    }`

  /** Una entrada con enlace: grupo directo (Inicio, Por atender) o entrada dentro de un grupo. */
  const enlace = (href: string, etiqueta: string, icono: LucideIcon, sangria = false) => {
    const esActivo = href === activo
    const I = icono
    return (
      <Link
        key={href}
        href={href}
        aria-current={esActivo ? 'page' : undefined}
        aria-label={colapsado ? etiqueta : undefined}
        title={colapsado ? etiqueta : undefined}
        className={`${claseEnlace(esActivo, colapsado)} ${sangria && !colapsado ? 'pl-9' : ''}`}
      >
        <I className="w-[18px] h-[18px] shrink-0" strokeWidth={2} aria-hidden />
        {!colapsado && <span className="truncate">{etiqueta}</span>}
      </Link>
    )
  }

  const hayInterruptor = menu.administrar !== null

  return (
    <aside
      className={`${ancho} transition-[width,min-width] duration-200 bg-ink-0 border-r border-brand-10 flex flex-col overflow-y-auto overflow-x-hidden`}
      aria-label="Secciones de Recursos Humanos"
    >
      {!colapsado && (
        <div className="px-4 py-3.5 border-b border-brand-10 space-y-3">
          <div>
            <div className="text-[15px] font-bold text-brand-100 leading-none truncate">Recursos Humanos</div>
            <div className="text-[11px] text-ink-60 mt-1">Grupo MPL</div>
          </div>
          {hayInterruptor && (
            <InterruptorEspacio espacio={espacio} homeAdministrar={homeAdministrar} onElegir={onElegirEspacio} textoAdministrar={textoAdministrar} />
          )}
        </div>
      )}

      <nav className="flex-1 py-2" aria-label={espacio === 'administrar' ? (textoAdministrar === 'Administrar' ? 'Administrar RRHH' : textoAdministrar) : 'Mi espacio'}>
        {colapsado
          ? grupos.flatMap(g => g.href
              ? [enlace(g.href, g.title, Icono(g.id))]
              : g.items.map(i => enlace(i.href, i.label, Icono(i.clave))))
          : grupos.map(g => grupo(g))}
      </nav>

      <div className={`border-t border-brand-10 py-3 flex flex-col gap-2.5 ${colapsado ? 'px-3 items-center' : 'px-4'}`}>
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

  function grupo(g: GrupoMenuRrhh) {
    if (g.href) return enlace(g.href, g.title, Icono(g.id))
    const esAbierto = g.id === abiertoAhora
    const contieneActivo = g.items.some(i => i.href === activo)
    const I = Icono(g.id)
    return (
      <div key={g.id}>
        <button
          type="button"
          aria-expanded={esAbierto}
          aria-controls={`grupo-${g.id}`}
          onClick={() => setAbierto(esAbierto ? null : g.id)}
          className={`w-[calc(100%-1rem)] flex items-center gap-2.5 mx-2 px-3 py-2 rounded-sm text-[13px] font-medium transition-colors ${
            contieneActivo ? 'text-accent font-semibold' : 'text-ink-60 hover:bg-page hover:text-brand-100'
          }`}
        >
          <I className="w-[18px] h-[18px] shrink-0" strokeWidth={2} aria-hidden />
          <span className="truncate flex-1 text-left">{g.title}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform ${esAbierto ? 'rotate-180' : ''}`}
            strokeWidth={2}
            aria-hidden
          />
        </button>
        {esAbierto && (
          <div id={`grupo-${g.id}`} className="pb-1">
            {g.items.map(i => enlace(i.href, i.label, Icono(i.clave), true))}
          </div>
        )}
      </div>
    )
  }
}
