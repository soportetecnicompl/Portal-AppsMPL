'use client'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Bell } from 'lucide-react'
import {
  contarMisPendientes, listarMisNotificaciones, marcarNotificacionLeida, marcarTodasLeidas,
} from '@/lib/rrhh/notificaciones-actions'

/**
 * La campana de RRHH y su contador.
 *
 * El NÚMERO son los pendientes reales (lo que hay por resolver más el Pulse sin responder): el
 * layout lo calcula en el servidor al cargar y el provider lo vuelve a pedir cada vez que cambia la
 * ruta (si ese conteo falla, se queda el último número conocido). Sin tiempo real. La LISTA de la
 * campana sale de las notificaciones guardadas; marcar una como leída no cambia el número (leer un
 * aviso no resuelve nada).
 *
 * `useContadorPendientes()` devuelve null fuera del provider: la barra inferior y la campana siguen
 * funcionando sin él (sin insignia la primera, sin campana la segunda).
 */
const PENDIENTES = '/portales/rrhh/pendientes'

const ContadorContext = createContext<number | null>(null)

export function useContadorPendientes(): number | null {
  return useContext(ContadorContext)
}

/** Lo que dice la insignia: hasta 9 el número, desde 10 "9+". */
export function textoInsignia(n: number): string {
  return n >= 10 ? '9+' : String(n)
}

export function NotificacionesProvider({ contadorInicial, children }: { contadorInicial: number; children: React.ReactNode }) {
  const pathname = usePathname()
  const [contador, setContador] = useState(contadorInicial)

  // Si el layout vuelve a renderizar en el servidor (router.refresh), manda su número nuevo.
  const [inicialVisto, setInicialVisto] = useState(contadorInicial)
  if (inicialVisto !== contadorInicial) {
    setInicialVisto(contadorInicial)
    setContador(contadorInicial)
  }

  // En el primer render el número ya viene del servidor: solo se vuelve a contar al navegar.
  const rutaContada = useRef(pathname)
  useEffect(() => {
    if (rutaContada.current === pathname) return
    rutaContada.current = pathname
    let vigente = true
    // `null` es un conteo fallido: se queda el último número, no baja a 0 ni anuncia "0 pendientes".
    contarMisPendientes()
      .then(n => { if (vigente && n !== null) setContador(n) })
      // La Server Action sí se rechaza en el cliente si la red o el despliegue fallan: si la red
      // falla, se conserva el último número.
      .catch(() => {})
    return () => { vigente = false }
  }, [pathname])

  return (
    <ContadorContext.Provider value={contador}>
      {children}
      {/* Siempre montada: el lector de pantalla anuncia cuando el número cambia, no al cargar. */}
      <span role="status" className="sr-only">{`${contador} pendientes`}</span>
    </ContadorContext.Provider>
  )
}

type Aviso = Extract<Awaited<ReturnType<typeof listarMisNotificaciones>>, { ok: true }>['avisos'][number]

/**
 * Solo rutas internas: el href viene de la base y no se navega a otro sitio con él. La barra
 * invertida tampoco: el navegador la lee como `/`, y `/\otro.sitio` sería `//otro.sitio`.
 */
export const esRutaInterna = (href: string) => href.startsWith('/') && !href.startsWith('//') && !href.includes('\\')

const NO_SE_PUDO_LISTAR = 'No se pudieron cargar los avisos.'

/** La campana del computador, arriba junto a Buscar; en el celular el número va en la barra inferior. */
export function Campana() {
  const contador = useContadorPendientes()
  const router = useRouter()
  const pathname = usePathname()
  const [abierto, setAbierto] = useState(false)
  const [avisos, setAvisos] = useState<Aviso[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const contenedor = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const cerrar = useCallback((devolverFoco: boolean) => {
    setAbierto(false)
    if (devolverFoco) boton.current?.focus()
  }, [])

  function abrir() {
    setAvisos(null)
    setError(null)
    setAbierto(true)
  }

  // Si la ruta cambia (un enlace de otra parte, atrás), el panel no queda abierto encima.
  const [rutaVista, setRutaVista] = useState(pathname)
  if (rutaVista !== pathname) {
    setRutaVista(pathname)
    setAbierto(false)
  }

  // Cada apertura vuelve a leer la lista; una respuesta que llega con el panel ya cerrado se descarta.
  useEffect(() => {
    if (!abierto) return
    let vigente = true
    listarMisNotificaciones()
      .then(r => {
        if (!vigente) return
        if (r.ok) setAvisos(r.avisos)
        else setError(NO_SE_PUDO_LISTAR)
      })
      .catch(() => { if (vigente) setError(NO_SE_PUDO_LISTAR) })
    return () => { vigente = false }
  }, [abierto])

  // Al abrir, el foco entra al panel. Esc cierra y devuelve el foco a la campana; el clic afuera
  // cierra; si el foco sale del panel (Tab, Ctrl+K), también, sin robarlo.
  useEffect(() => {
    if (!abierto) return
    panel.current?.focus()
    function alTeclear(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        cerrar(true)
      }
    }
    function alTocar(e: PointerEvent | MouseEvent) {
      if (!contenedor.current?.contains(e.target as Node)) cerrar(false)
    }
    function alEnfocar(e: FocusEvent) {
      if (e.target instanceof Node && !contenedor.current?.contains(e.target)) cerrar(false)
    }
    document.addEventListener('keydown', alTeclear)
    document.addEventListener('mousedown', alTocar)
    document.addEventListener('focusin', alEnfocar)
    return () => {
      document.removeEventListener('keydown', alTeclear)
      document.removeEventListener('mousedown', alTocar)
      document.removeEventListener('focusin', alEnfocar)
    }
  }, [abierto, cerrar])

  if (contador === null) return null

  async function abrirAviso(a: Aviso) {
    // Primero se marca (con la acción, que valida el id y la sesión); un fallo no impide ir.
    await marcarNotificacionLeida(a.id).catch(() => null)
    cerrar(false)
    if (esRutaInterna(a.href)) router.push(a.href)
  }

  async function marcarTodas() {
    setError(null)
    const r = await marcarTodasLeidas().catch(() => null)
    if (r?.ok) setAvisos(lista => lista?.map(a => ({ ...a, leida: true })) ?? lista)
    else setError(r?.error ?? 'No se pudieron marcar las notificaciones. Inténtalo de nuevo en un momento.')
  }

  const hayNoLeidos = avisos?.some(a => !a.leida) ?? false

  return (
    <div ref={contenedor} className="relative">
      <button
        ref={boton}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={`Notificaciones: ${contador} pendientes`}
        onClick={() => (abierto ? cerrar(true) : abrir())}
        className="relative flex items-center justify-center min-h-11 min-w-11 rounded-md border border-brand-10 bg-ink-0 text-ink-60 hover:text-brand-100"
      >
        <Bell className="w-4 h-4" strokeWidth={2} aria-hidden />
        {contador > 0 && (
          <span
            aria-hidden
            className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-error-100 text-ink-0 text-[11px] font-semibold leading-5 text-center tabular-nums"
          >
            {textoInsignia(contador)}
          </span>
        )}
      </button>

      {abierto && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Notificaciones"
          tabIndex={-1}
          className="absolute right-0 top-full mt-2 z-40 w-80 max-h-[70vh] overflow-y-auto bg-ink-0 border border-brand-10 rounded-md shadow-4 outline-none"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-brand-10">
            <span className="text-[14px] font-bold text-brand-100">Notificaciones</span>
            {hayNoLeidos && (
              <button type="button" onClick={marcarTodas} className="min-h-11 px-2 text-[12px] text-brand hover:underline">
                Marcar todas como leídas
              </button>
            )}
          </div>

          <p role="status" className={avisos === null || avisos.length === 0 || error ? 'px-4 py-3 text-[13px] text-ink-60' : 'sr-only'}>
            {error ?? (avisos === null ? 'Cargando…' : avisos.length === 0 ? 'No tenés avisos.' : '')}
          </p>

          {avisos && avisos.length > 0 && (
            <ul className="divide-y divide-brand-10">
              {avisos.map(a => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => abrirAviso(a)}
                    className="flex w-full items-center min-h-11 px-4 py-2 text-left text-[13px] text-ink-100 hover:bg-brand-10/40"
                  >
                    {!a.leida && <span className="sr-only">Sin leer: </span>}
                    <span className={a.leida ? '' : 'font-semibold'}>{a.titulo}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-brand-10">
            <Link
              href={PENDIENTES}
              onClick={() => cerrar(false)}
              className="flex items-center min-h-11 px-4 text-[13px] font-medium text-brand hover:underline"
            >
              Ver todos los pendientes
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
