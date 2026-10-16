'use client'
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search, X } from 'lucide-react'
import { buscarRrhh } from '@/lib/rrhh/buscador-actions'
import { MIN_CONSULTA, normalizarConsulta, type GrupoBusqueda, type ResultadoBusqueda, type ResultadosBusqueda } from '@/lib/rrhh/buscador'

/**
 * El buscador de RRHH: un diálogo modal con el patrón combobox (el foco se queda en el campo y la
 * opción activa se anuncia con aria-activedescendant). El `BuscadorProvider` es dueño del estado
 * abierto y del atajo Ctrl/Cmd+K; `useBuscador()` devuelve null fuera de él, así la barra inferior
 * sigue funcionando sin provider. Al cerrar, el foco vuelve a quien lo abrió.
 */
const DEBOUNCE_MS = 250

const GRUPOS: { clave: GrupoBusqueda; titulo: string }[] = [
  { clave: 'pantallas', titulo: 'Pantallas' },
  { clave: 'personas', titulo: 'Personas' },
  { clave: 'solicitudes', titulo: 'Solicitudes y trámites' },
]

const BuscadorContext = createContext<{ abrir(): void } | null>(null)

export function useBuscador(): { abrir(): void } | null {
  return useContext(BuscadorContext)
}

export function BuscadorProvider({ children }: { children: React.ReactNode }) {
  const [abierto, setAbierto] = useState(false)
  const quienAbrio = useRef<HTMLElement | null>(null)

  const abiertoRef = useRef(false)

  const abrir = useCallback(() => {
    // Con el cuadro ya abierto, Ctrl+K no hace nada: si no, "quien abrió" pasaría a ser el propio campo.
    if (abiertoRef.current) return
    abiertoRef.current = true
    quienAbrio.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setAbierto(true)
  }, [])

  const cerrar = useCallback(() => {
    abiertoRef.current = false
    setAbierto(false)
    quienAbrio.current?.focus()
    quienAbrio.current = null
  }, [])

  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        // Con otro diálogo modal abierto (el panel Menú) no se apila un segundo encima.
        if (!abiertoRef.current && document.querySelector('[aria-modal="true"]')) return
        abrir()
      }
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [abrir])

  const valor = useMemo(() => ({ abrir }), [abrir])

  return (
    <BuscadorContext.Provider value={valor}>
      {children}
      {abierto && <DialogoBuscador onCerrar={cerrar} />}
    </BuscadorContext.Provider>
  )
}

/** El botón del escritorio, a la derecha arriba del contenido; en el celular lo reemplaza la barra inferior. */
export function BotonBuscarEscritorio() {
  const buscador = useBuscador()
  if (!buscador) return null
  return (
    <div className="hidden md:flex justify-end px-6 pt-3">
      <button
        type="button"
        onClick={buscador.abrir}
        className="flex items-center gap-2 min-h-9 px-3 rounded-md border border-brand-10 bg-ink-0 text-[13px] text-ink-60 hover:text-brand-100"
      >
        <Search className="w-4 h-4" strokeWidth={2} aria-hidden />
        Buscar
        <kbd className="ml-2 rounded border border-brand-10 px-1.5 text-[11px] text-ink-40">Ctrl K</kbd>
      </button>
    </div>
  )
}

type Respuesta = { q: string; resultado: { ok: true; resultados: ResultadosBusqueda } | { ok: false; error: string } }

export function DialogoBuscador({ onCerrar }: { onCerrar(): void }) {
  const router = useRouter()
  const idBase = useId()
  const idLista = `${idBase}-lista`
  const [consulta, setConsulta] = useState('')
  const [respuesta, setRespuesta] = useState<Respuesta | null>(null)
  const [activo, setActivo] = useState(-1)
  const dialogo = useRef<HTMLDivElement>(null)
  const campo = useRef<HTMLInputElement>(null)

  const q = normalizarConsulta(consulta)

  useEffect(() => {
    campo.current?.focus()
  }, [])

  // Debounce + descarte: cada ejecución del efecto invalida a la anterior, así que una respuesta
  // que llega cuando la consulta ya cambió no se guarda.
  useEffect(() => {
    if (q === null) return
    let vigente = true
    const timer = setTimeout(() => {
      buscarRrhh(q)
        .then(resultado => {
          if (!vigente) return
          setRespuesta({ q, resultado })
          setActivo(-1)
        })
        .catch(() => {
          if (vigente) setRespuesta({ q, resultado: { ok: false, error: 'No se pudo buscar. Intentá de nuevo.' } })
        })
    }, DEBOUNCE_MS)
    return () => {
      vigente = false
      clearTimeout(timer)
    }
  }, [q])

  const resultadosActuales = respuesta && respuesta.q === q && respuesta.resultado.ok ? respuesta.resultado.resultados : null
  const opciones: ResultadoBusqueda[] = useMemo(
    () => (resultadosActuales ? GRUPOS.flatMap(g => resultadosActuales[g.clave]) : []),
    [resultadosActuales],
  )
  const idOpcion = (i: number) => `${idBase}-opt-${i}`

  function ir(r: ResultadoBusqueda) {
    router.push(r.href)
    onCerrar()
  }

  // Esc y la trampa de Tab escuchan en `document`, no en el diálogo: tras un clic en una zona no
  // enfocable el foco queda en el propio diálogo (tabIndex -1) o fuera de él, y aun así tienen que
  // funcionar. Misma guarda que el panel Menú de la barra inferior.
  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCerrar()
        return
      }
      if (e.key !== 'Tab') return
      const caja = dialogo.current
      const enfocables = Array.from(caja?.querySelectorAll<HTMLElement>('input, button:not([disabled])') ?? [])
      const primero = enfocables[0]
      const ultimo = enfocables[enfocables.length - 1]
      if (!caja || !primero || !ultimo) return
      const activo = document.activeElement
      const fuera = activo === caja || !caja.contains(activo)
      if (e.shiftKey && (activo === primero || fuera)) {
        e.preventDefault()
        ultimo.focus()
      } else if (!e.shiftKey && (activo === ultimo || fuera)) {
        e.preventDefault()
        primero.focus()
      }
    }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  // La opción activa (con ↑/↓) se mantiene a la vista dentro de la lista.
  useEffect(() => {
    if (activo < 0) return
    document.getElementById(`${idBase}-opt-${activo}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [activo, idBase])

  function alTeclearEnCampo(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (opciones.length === 0) return
      const paso = e.key === 'ArrowDown' ? 1 : -1
      setActivo(a => (a === -1 ? (paso === 1 ? 0 : opciones.length - 1) : (a + paso + opciones.length) % opciones.length))
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      const elegida = opciones[activo === -1 ? 0 : activo]
      if (elegida) {
        e.preventDefault()
        ir(elegida)
      }
    }
  }

  let mensaje: string | null = null
  if (q === null) mensaje = `Escribí al menos ${MIN_CONSULTA} letras.`
  else if (!respuesta || respuesta.q !== q) mensaje = 'Buscando…'
  else if (!respuesta.resultado.ok) mensaje = respuesta.resultado.error
  else if (opciones.length === 0) mensaje = `Nada coincide con «${q}».`

  let indice = 0
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40 hidden md:block" aria-hidden onClick={onCerrar} />
      <div
        ref={dialogo}
        role="dialog"
        aria-modal="true"
        aria-label="Buscar en Recursos Humanos"
        tabIndex={-1}
        className="absolute inset-0 md:inset-auto md:top-20 md:left-0 md:right-0 md:max-w-xl md:mx-auto flex flex-col bg-ink-0 md:rounded-lg md:shadow-4"
      >
        <div className="flex items-center gap-2 px-4 py-2 border-b border-brand-10">
          <Search className="w-4 h-4 shrink-0 text-ink-40" strokeWidth={2} aria-hidden />
          <input
            ref={campo}
            type="text"
            role="combobox"
            aria-label="Buscar"
            aria-expanded={opciones.length > 0}
            aria-controls={idLista}
            aria-activedescendant={activo >= 0 && opciones[activo] ? idOpcion(activo) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            value={consulta}
            onChange={e => setConsulta(e.target.value)}
            onKeyDown={alTeclearEnCampo}
            placeholder="Buscar pantallas, personas, trámites…"
            className="flex-1 min-h-11 bg-transparent text-[14px] text-brand-100 outline-none"
          />
          <button type="button" onClick={onCerrar} className="flex items-center gap-1.5 min-h-11 px-3 text-[13px] text-ink-60">
            <X className="w-4 h-4" strokeWidth={2} aria-hidden />
            Cerrar
          </button>
        </div>

        {/* Siempre montada (solo cambia el texto): un lector de pantalla anuncia los cambios de una región viva que ya existía. */}
        <p className={mensaje ? 'px-4 py-3 text-[13px] text-ink-60' : 'sr-only'} role="status">
          {mensaje}
        </p>

        <ul id={idLista} role="listbox" aria-label="Resultados" className="max-h-[70vh] overflow-y-auto pb-2">
          {resultadosActuales &&
            GRUPOS.map(g => {
              const lista = resultadosActuales[g.clave]
              if (lista.length === 0) return null
              return (
                <li key={g.clave} role="none">
                  <ul role="group" aria-label={g.titulo}>
                    <li role="presentation" aria-hidden className="px-4 pt-3 pb-1 text-[10px] font-bold text-ink-60 uppercase tracking-widest">
                      {g.titulo}
                    </li>
                    {lista.map(r => {
                      const i = indice++
                      return (
                        <li
                          key={`${r.grupo}-${r.clave}`}
                          id={idOpcion(i)}
                          role="option"
                          aria-selected={i === activo}
                          onClick={() => ir(r)}
                          onMouseMove={() => setActivo(i)}
                          className={`flex flex-col justify-center min-h-11 px-4 py-1.5 cursor-pointer ${i === activo ? 'bg-brand-10' : ''}`}
                        >
                          <span className="text-[14px] font-medium text-brand-100">{r.titulo}</span>
                          <span className="text-[12px] text-ink-60">{r.detalle}</span>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              )
            })}
        </ul>
      </div>
    </div>
  )
}
