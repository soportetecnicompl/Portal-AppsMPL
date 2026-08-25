'use client'
import { useCallback, useSyncExternalStore } from 'react'

export type ViewMode = 'list' | 'grid' | 'lateral'

const MODOS: readonly string[] = ['list', 'grid', 'lateral']
const POR_DEFECTO: ViewMode = 'list'

/**
 * El modo de vista vive en `localStorage`, que es estado EXTERNO a React.
 *
 * Antes esto era `useState` más un `useEffect` que leía el almacenamiento al montar y hacía
 * `setMode`. Funcionaba, pero es un render en cascada por cada vista que usa el hook, y
 * `react-hooks/set-state-in-effect` lo marcaba con razón: escribir estado sincrónicamente en un
 * efecto es precisamente lo que la regla pide evitar.
 *
 * `useSyncExternalStore` es la herramienta para esto: React lee el valor cuando lo necesita, sin
 * efecto y sin render extra. El tercer argumento es el valor del SERVIDOR, donde no hay
 * `localStorage`; React usa ése durante la hidratación y pasa al del cliente después, que es lo que
 * evita el desajuste en vez de taparlo.
 */
const escuchas = new Set<() => void>()

function leer(key: string): ViewMode {
  try {
    const guardado = localStorage.getItem(`it-mgr-view-${key}`)
    return guardado && MODOS.includes(guardado) ? (guardado as ViewMode) : POR_DEFECTO
  } catch {
    // Modo privado, o el almacenamiento deshabilitado. El default sirve igual.
    return POR_DEFECTO
  }
}

export function useViewMode(key: string): [ViewMode, (m: ViewMode) => void] {
  const suscribir = useCallback((avisar: () => void) => {
    escuchas.add(avisar)
    // `storage` avisa de los cambios de OTRAS pestañas; los de esta los avisa `cambiar`.
    window.addEventListener('storage', avisar)
    return () => {
      escuchas.delete(avisar)
      window.removeEventListener('storage', avisar)
    }
  }, [])

  const mode = useSyncExternalStore(suscribir, () => leer(key), () => POR_DEFECTO)

  const change = useCallback((m: ViewMode) => {
    try { localStorage.setItem(`it-mgr-view-${key}`, m) } catch {}
    // El evento `storage` NO dispara en la pestaña que escribió, así que hay que avisar a mano.
    for (const avisar of escuchas) avisar()
  }, [key])

  return [mode, change]
}

export function ViewToggle({ mode, onChange }: { mode: ViewMode; onChange: (m: ViewMode) => void }) {
  const opts: { id: ViewMode; title: string; icon: React.ReactNode }[] = [
    { id: 'list',    title: 'Listado',       icon: <ListIcon />    },
    { id: 'grid',    title: 'Cuadrícula',    icon: <GridIcon />    },
    { id: 'lateral', title: 'Vista lateral', icon: <LateralIcon /> },
  ]
  return (
    <div className="flex bg-ink-0 border border-brand-10 rounded-sm overflow-hidden">
      {opts.map((o, i) => (
        <button
          key={o.id}
          title={o.title}
          onClick={() => onChange(o.id)}
          className={`px-2.5 py-2 transition-colors ${i < opts.length - 1 ? 'border-r border-brand-10' : ''} ${
            mode === o.id ? 'bg-brand-hover text-ink-0' : 'text-ink-60 hover:text-brand-100 hover:bg-page'
          }`}
        >
          {o.icon}
        </button>
      ))}
    </div>
  )
}

function ListIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor">
      <rect x="1" y="2.5" width="13" height="1.5" rx="0.75"/>
      <rect x="1" y="6.5" width="13" height="1.5" rx="0.75"/>
      <rect x="1" y="10.5" width="13" height="1.5" rx="0.75"/>
    </svg>
  )
}

function GridIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor">
      <rect x="1" y="1" width="5.5" height="5.5" rx="1"/>
      <rect x="8.5" y="1" width="5.5" height="5.5" rx="1"/>
      <rect x="1" y="8.5" width="5.5" height="5.5" rx="1"/>
      <rect x="8.5" y="8.5" width="5.5" height="5.5" rx="1"/>
    </svg>
  )
}

function LateralIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor">
      <rect x="1" y="1" width="4.5" height="13" rx="1"/>
      <rect x="7.5" y="1" width="6.5" height="13" rx="1"/>
    </svg>
  )
}
