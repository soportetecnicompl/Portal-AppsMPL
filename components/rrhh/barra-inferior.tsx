'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowLeft, CheckSquare, LayoutDashboard, Menu, X } from 'lucide-react'
import type { SeccionMenu } from '@/components/portal-sidebar'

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

export function BarraInferiorRrhh({ secciones }: { secciones: SeccionMenu[] }) {
  const pathname = usePathname()
  const [abierto, setAbierto] = useState(false)
  const botonMenu = useRef<HTMLButtonElement>(null)
  const botonCerrar = useRef<HTMLButtonElement>(null)

  function cerrar() {
    setAbierto(false)
    botonMenu.current?.focus()
  }

  useEffect(() => {
    if (!abierto) return
    botonCerrar.current?.focus()
    function alTeclear(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setAbierto(false)
        botonMenu.current?.focus()
      }
    }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [abierto])

  // La raíz sólo coincide con la ruta exacta (es prefijo de todo el portal); Pendientes, también por subruta.
  const enInicio = pathname === RAIZ
  const enPendientes = pathname === PENDIENTES || pathname.startsWith(`${PENDIENTES}/`)

  const base = 'flex-1 flex flex-col items-center justify-center gap-0.5 min-h-11 min-w-11 py-1.5 text-[11px] font-medium transition-colors'
  const clase = (activo: boolean) => `${base} ${activo ? 'text-brand font-semibold' : 'text-ink-60'}`

  return (
    <>
      <nav
        aria-label="Navegación principal"
        className="md:hidden fixed inset-x-0 bottom-0 z-30 flex bg-ink-0 border-t border-brand-10 pb-[env(safe-area-inset-bottom)]"
      >
        <Link href={RAIZ} aria-current={enInicio ? 'page' : undefined} className={clase(enInicio)}>
          <LayoutDashboard className="w-5 h-5" strokeWidth={2} aria-hidden />
          Inicio
        </Link>
        <Link href={PENDIENTES} aria-current={enPendientes ? 'page' : undefined} className={clase(enPendientes)}>
          <CheckSquare className="w-5 h-5" strokeWidth={2} aria-hidden />
          Pendientes
        </Link>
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
            role="dialog"
            aria-modal="true"
            aria-label="Menú de Recursos Humanos"
            className="relative w-full max-h-[85vh] overflow-y-auto bg-ink-0 rounded-t-lg pb-[env(safe-area-inset-bottom)]"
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
                      onClick={() => setAbierto(false)}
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
                onClick={() => setAbierto(false)}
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
