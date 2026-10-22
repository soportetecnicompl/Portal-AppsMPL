'use client'
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { LogOut } from 'lucide-react'
import { consultarPorCodigo } from '@/lib/rrhh/casos/casos-actions'
import type { CasoParaReportante } from '@/lib/rrhh/casos/tipos'
import { Button } from '@/components/ui/button'
import { ConversacionCaso } from './conversacion-caso'

const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page font-mono text-sm uppercase tracking-wider text-ink-100 outline-none focus:border-brand transition-colors min-h-11 md:min-h-0'
// El mismo texto genérico que da la acción cuando no puede comprobar: no se inventa uno que diga más.
const FALLO = 'No se pudo comprobar el código, inténtalo más tarde'

/**
 * Seguir un caso anónimo con su código. El código vive SOLO en el estado de esta pantalla: no va a la
 * URL (el formulario es POST, el campo no tiene `name` y no se navega), ni a localStorage,
 * sessionStorage o una cookie, ni a la consola. Viaja únicamente en el cuerpo de las acciones.
 * "Salir" y `pagehide` lo borran del estado junto con el caso mostrado. Al abrir el caso, el foco va
 * a su encabezado.
 *
 * Los errores se muestran tal cual los da `consultarPorCodigo`: un código equivocado y uno mal escrito
 * dan el mismo mensaje, y la pantalla no agrega nada que distinga si un caso existe.
 *
 * Tras responder, la conversación se vuelve a leer con el mismo código (`alResponder`); la página no
 * se refresca, porque no tiene de dónde sacar el código.
 */
export function SeguimientoPorCodigo() {
  const id = useId()
  const [escrito, setEscrito] = useState('')
  const [abierto, setAbierto] = useState<{ codigo: string; caso: CasoParaReportante } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const consultando = useRef(false)
  // Sube con cada "Salir" y con pagehide: una lectura que vuelve tarde no resucita el caso que se cerró.
  const vuelta = useRef(0)
  const campo = useRef<HTMLInputElement>(null)
  const titulo = useRef<HTMLHeadingElement>(null)

  // Al salir de la página (también hacia el bfcache) se olvida todo: volver con "Atrás" no restaura
  // la conversación con el código en memoria.
  useEffect(() => {
    function olvidar() {
      vuelta.current += 1
      setAbierto(null)
      setEscrito('')
    }
    window.addEventListener('pagehide', olvidar)
    return () => window.removeEventListener('pagehide', olvidar)
  }, [])

  const vacio = escrito.trim() === ''

  function ver(e: FormEvent) {
    e.preventDefault()
    if (vacio || consultando.current) return
    consultando.current = true
    const esta = vuelta.current
    // Va tal cual se escribió: la acción quita espacios y guiones y corrige O/I/L.
    const codigo = escrito
    setError(null)
    startTransition(async () => {
      try {
        const r = await consultarPorCodigo(codigo)
        if (vuelta.current !== esta) return
        if (!r.ok) {
          setError(r.error)
          return
        }
        setEscrito('')
        setAbierto({ codigo, caso: r.caso })
        requestAnimationFrame(() => titulo.current?.focus())
      } catch {
        setError(FALLO)
      } finally {
        consultando.current = false
      }
    })
  }

  async function releer(codigo: string): Promise<boolean> {
    const esta = vuelta.current
    try {
      const r = await consultarPorCodigo(codigo)
      if (!r.ok || vuelta.current !== esta) return false
      setAbierto({ codigo, caso: r.caso })
      return true
    } catch {
      return false
    }
  }

  function salir() {
    vuelta.current += 1
    setAbierto(null)
    // El campo aparece en el siguiente render: se enfoca entonces.
    requestAnimationFrame(() => campo.current?.focus())
  }

  if (abierto) {
    return (
      <div className="space-y-5">
        <h2 ref={titulo} tabIndex={-1} className="text-sm font-semibold text-ink-100 outline-none">Tu caso</h2>
        <ConversacionCaso caso={abierto.caso} modo={{ tipo: 'codigo', codigo: abierto.codigo }}
                          alResponder={() => releer(abierto.codigo)} />
        <div className="border-t border-brand-10 pt-4 space-y-3">
          <p className="text-sm text-ink-60">
            Cuando termines, toca Salir: tu código no se guarda en este equipo.
          </p>
          <Button tamano="md" variante="secundario" className="min-h-11 md:min-h-0 w-full sm:w-auto" onClick={salir}
                  icono={<LogOut className="w-4 h-4" aria-hidden />}>
            Salir
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form method="post" onSubmit={ver} className="bg-ink-0 border border-brand-10 rounded-md p-4 sm:p-6 space-y-4">
      <div>
        <label htmlFor={`${id}-codigo`} className="block text-xs text-ink-60 mb-1">Tu código</label>
        <input id={`${id}-codigo`} ref={campo} type="text" className={INP} value={escrito}
               autoComplete="off" spellCheck={false} autoCapitalize="characters" autoCorrect="off" inputMode="text"
               maxLength={40} aria-describedby={`${id}-ayuda`}
               onChange={e => { setEscrito(e.target.value); setError(null) }} />
        <p id={`${id}-ayuda`} className="text-xs text-ink-60 mt-1">
          Es el código de 20 letras y números que recibiste al reportar. Los guiones son opcionales.
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      <div className="flex justify-end">
        <Button tamano="md" type="submit" className="min-h-11 md:min-h-0 w-full sm:w-auto"
                cargando={isPending} disabled={vacio || isPending}>
          Ver mi caso
        </Button>
      </div>
    </form>
  )
}
