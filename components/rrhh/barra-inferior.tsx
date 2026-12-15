'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { ArrowLeft, CheckSquare, LayoutDashboard, Menu, Search, X } from 'lucide-react'
import type { SeccionMenu } from '@/components/portal-sidebar'
import { useBuscador } from '@/components/rrhh/buscador'
import { textoInsignia, useContadorPendientes } from '@/components/rrhh/notificaciones'

/**
 * La barra inferior del celular de RRHH (sólo bajo `md`; arriba de eso manda la barra lateral).
 *
 * Tiene tres botones fijos —Inicio, Pendientes y Menú— y el panel Menú, una hoja desde abajo con
 * TODAS las entradas de `secciones`. Las secciones llegan de `seccionesDelMenu`, la única fuente
 * del menú, así que lo que se ve acá es exactamente lo que ve la barra lateral.
 *
 * El panel es un diálogo modal: se cierra con Esc, con el fondo, con "Cerrar" y al elegir un
 * enlace, y al cerrar el foco vuelve al botón Menú (si no, quien navega con teclado o lector de
 * pantalla queda en el aire, sobre un elemento que ya no existe).
 */
const RAIZ = '/portales/rrhh'
const PENDIENTES = `${RAIZ}/pendientes`

export function BarraInferiorRrhh({
  secciones,
  inicioHref,
  selectorEspacio,
}: {
  secciones: SeccionMenu[]
  inicioHref: string
  /** El interruptor Mi espacio / Administrar, que se pinta arriba del panel Menú. Sin él, el panel queda como siempre. */
  selectorEspacio?: ReactNode
}) {
  const pathname = usePathname()
  const buscador = useBuscador()
  // El número de pendientes (null sin el provider de notificaciones: entonces no hay insignia).
  const contador = useContadorPendientes()
  const conInsignia = contador !== null && contador > 0
  const [abierto, setAbierto] = useState(false)
  const botonMenu = useRef<HTMLButtonElement>(null)
  const botonCerrar = useRef<HTMLButtonElement>(null)
  const dialogo = useRef<HTMLDivElement>(null)

  const cerrar = useCallback(() => {
    setAbierto(false)
    botonMenu.current?.focus()
  }, [])

  // Si la ruta cambia (atrás, un enlace de otra parte), el panel no puede quedar abierto encima.
  const [rutaVista, setRutaVista] = useState(pathname)
  if (rutaVista !== pathname) {
    setRutaVista(pathname)
    setAbierto(false)
  }

  useEffect(() => {
    if (!abierto) return
    botonCerrar.current?.focus()
    function alTeclear(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        cerrar()
        return
      }
      if (e.key !== 'Tab') return
      // Trampa de foco: el diálogo es modal, así que Tab da la vuelta dentro de él.
      const enfocables = Array.from(
        dialogo.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [],
      )
      const primero = enfocables[0]
      const ultimo = enfocables[enfocables.length - 1]
      if (!primero || !ultimo) return
      const activo = document.activeElement
      if (e.shiftKey && (activo === primero || !dialogo.current?.contains(activo))) {
        e.preventDefault()
        ultimo.focus()
      } else if (!e.shiftKey && (activo === ultimo || !dialogo.current?.contains(activo))) {
        e.preventDefault()
        primero.focus()
      }
    }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [abierto, cerrar])

  // La raíz sólo coincide con la ruta exacta (es prefijo de todo el portal); Pendientes, también por subruta.
  const enInicio = pathname === inicioHref
  const enPendientes = pathname === PENDIENTES || pathname.startsWith(`${PENDIENTES}/`)

  // En el panel, la misma regla: la raíz sólo por ruta exacta, el resto también por subruta.
  const esActual = (href: string) =>
    href === RAIZ ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)

  const base = 'flex-1 flex flex-col items-center justify-center gap-0.5 min-h-11 min-w-11 py-1.5 text-[11px] font-medium transition-colors'
  const clase = (activo: boolean) => `${base} ${activo ? 'text-brand font-semibold' : 'text-ink-60'}`

  return (
    <>
      <nav
        aria-label="Navegación principal"
        className="md:hidden fixed inset-x-0 bottom-0 z-30 flex bg-ink-0 border-t border-brand-10 pb-[env(safe-area-inset-bottom)]"
      >
        <Link href={inicioHref} aria-current={enInicio ? 'page' : undefined} className={clase(enInicio)}>
          <LayoutDashboard className="w-5 h-5" strokeWidth={2} aria-hidden />
          Inicio
        </Link>
        <Link
          href={PENDIENTES}
          aria-current={enPendientes ? 'page' : undefined}
          aria-label={conInsignia ? `Pendientes: ${contador} por atender` : undefined}
          className={clase(enPendientes)}
        >
          <span className="relative">
            <CheckSquare className="w-5 h-5" strokeWidth={2} aria-hidden />
            {conInsignia && (
              <span
                aria-hidden
                className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-error-100 text-ink-0 text-[10px] font-semibold leading-4 text-center tabular-nums"
              >
                {textoInsignia(contador)}
              </span>
            )}
          </span>
          Pendientes
        </Link>
        {buscador && (
          <button type="button" aria-haspopup="dialog" onClick={buscador.abrir} className={clase(false)}>
            <Search className="w-5 h-5" strokeWidth={2} aria-hidden />
            Buscar
          </button>
        )}
        <button
          ref={botonMenu}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={abierto}
          onClick={() => setAbierto(true)}
          className={clase(abierto)}
        >
          <Menu className="w-5 h-5" strokeWidth={2} aria-hidden />
          Menú
        </button>
      </nav>

      {abierto && (
        <div className="md:hidden fixed inset-0 z-40 flex items-end">
          <div className="absolute inset-0 bg-black/40" aria-hidden onClick={cerrar} />
          <div
            ref={dialogo}
            role="dialog"
            aria-modal="true"
            aria-label="Menú de Recursos Humanos"
            className="relative w-full max-h-[85dvh] overflow-y-auto bg-ink-0 rounded-t-lg pb-[env(safe-area-inset-bottom)]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-brand-10">
              <span className="text-[15px] font-bold text-brand-100">Recursos Humanos</span>
              <button
                ref={botonCerrar}
                type="button"
                onClick={cerrar}
                className="flex items-center gap-1.5 min-h-11 px-3 text-[13px] text-ink-60"
              >
                <X className="w-4 h-4" strokeWidth={2} aria-hidden />
                Cerrar
              </button>
            </div>

            {selectorEspacio && <div className="px-4 pt-3">{selectorEspacio}</div>}

            {secciones.map(seccion => (
              <div key={seccion.title}>
                <p className="px-4 pt-3 pb-1 text-[10px] font-bold text-ink-60 uppercase tracking-widest">
                  {seccion.title}
                </p>
                {seccion.items.map(item => {
                  const Icon = item.icon
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={cerrar}
                      aria-current={esActual(item.href) ? 'page' : undefined}
                      className="flex items-center gap-3 min-h-11 px-4 text-[14px] font-medium text-ink-60"
                    >
                      <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} aria-hidden />
                      {item.label}
                    </Link>
                  )
                })}
              </div>
            ))}

            <div className="border-t border-brand-10 mt-2">
              <Link
                href="/portales"
                onClick={cerrar}
                className="flex items-center gap-3 min-h-11 px-4 text-[13px] text-ink-60"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                Volver al portal
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
