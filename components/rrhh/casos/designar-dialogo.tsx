'use client'
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from 'react'
import { useRouter } from 'next/navigation'
import { designarEnCaso, opcionesDeDesignacion, quitarDesignadoDeCaso } from '@/lib/rrhh/casos/atencion-actions'
import type { ConNombre } from '@/lib/rrhh/casos/tipos'
import { Button } from '@/components/ui/button'

const FALLO = 'No se pudo designar, inténtalo de nuevo'
const BOTON = 'min-h-11 md:min-h-0'
const ENFOCABLES = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

type Modo = 'designar' | 'quitar'

/**
 * Designar y quitar en un caso. El botón "Designar" abre el diálogo y SOLO entonces pide los
 * candidatos al servidor (`opcionesDeDesignacion`: ficha y nombre, ya sin quien mira ni los que están
 * en conflicto o ya designados). "Quitar" aparece si hay designados y no pide nada. Al terminar,
 * `router.refresh()`. Los errores, tal cual. El diálogo enfoca adentro, encierra el Tab, se cierra
 * con Escape y devuelve el foco al botón que lo abrió; si se quitó al último designado, "Quitar" va a
 * desaparecer con el refresh y el foco va a "Designar".
 */
export function DesignarDialogo({ casoId, designados }: { casoId: string; designados: ConNombre[] }) {
  const [modo, setModo] = useState<Modo | null>(null)
  const botonDesignar = useRef<HTMLButtonElement>(null)
  const botonQuitar = useRef<HTMLButtonElement>(null)

  function cerrar(quitoAlUltimo = false) {
    const origen = modo === 'quitar' && !quitoAlUltimo ? botonQuitar.current : botonDesignar.current
    setModo(null)
    origen?.focus()
  }

  return (
    <>
      <Button ref={botonDesignar} variante="secundario" onClick={() => setModo('designar')} className={BOTON}>
        Designar
      </Button>
      {designados.length > 0 && (
        <Button ref={botonQuitar} variante="secundario" onClick={() => setModo('quitar')} className={BOTON}>
          Quitar
        </Button>
      )}
      {modo && <Dialogo casoId={casoId} modo={modo} designados={designados} alCerrar={cerrar} />}
    </>
  )
}

function Dialogo({ casoId, modo, designados, alCerrar }: {
  casoId: string
  modo: Modo
  designados: ConNombre[]
  alCerrar: (quitoAlUltimo?: boolean) => void
}) {
  const router = useRouter()
  const titulo = useId()
  const caja = useRef<HTMLDivElement>(null)
  const [candidatos, setCandidatos] = useState<ConNombre[] | null>(null)
  const [elegido, setElegido] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const enviando = useRef(false)

  useEffect(() => {
    caja.current?.focus()
    if (modo !== 'designar') return
    let vigente = true
    opcionesDeDesignacion(casoId)
      .then(r => {
        if (!vigente) return
        if (r.ok) setCandidatos(r.candidatos)
        else setError(r.error)
      })
      .catch(() => { if (vigente) setError(FALLO) })
    return () => { vigente = false }
  }, [casoId, modo])

  function ejecutar(accion: () => Promise<{ ok: true } | { ok: false; error: string }>, quitaAlUltimo = false) {
    if (enviando.current) return
    enviando.current = true
    setError(null)
    startTransition(async () => {
      try {
        const r = await accion()
        if (!r.ok) {
          setError(r.error)
          return
        }
        router.refresh()
        alCerrar(quitaAlUltimo)
      } catch {
        setError(FALLO)
      } finally {
        enviando.current = false
      }
    })
  }

  function teclado(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      alCerrar()
      return
    }
    if (e.key !== 'Tab' || !caja.current) return
    const enfocables = [...caja.current.querySelectorAll<HTMLElement>(ENFOCABLES)].filter(el => el !== caja.current)
    if (enfocables.length === 0) return
    const primero = enfocables[0]
    const ultimo = enfocables[enfocables.length - 1]
    if (e.shiftKey && (document.activeElement === primero || document.activeElement === caja.current)) {
      e.preventDefault()
      ultimo.focus()
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault()
      primero.focus()
    }
  }

  return (
    <div className="fixed inset-0 bg-black-100/40 flex items-end sm:items-center justify-center p-4 z-50">
      <div ref={caja} role="dialog" aria-modal="true" aria-labelledby={titulo} tabIndex={-1} onKeyDown={teclado}
           className="w-full max-w-md bg-ink-0 rounded-md shadow-lg p-4 space-y-4 outline-none max-h-[90vh] overflow-y-auto">
        <h2 id={titulo} className="text-base font-semibold text-ink-100">
          {modo === 'designar' ? 'Designar a quién atiende el caso' : 'Quitar a quién atiende el caso'}
        </h2>

        {modo === 'designar' ? (
          candidatos === null ? (
            !error && <p className="text-sm text-ink-60" role="status">Buscando a quién se puede designar…</p>
          ) : candidatos.length === 0 ? (
            <p className="text-sm text-ink-60">No hay nadie más que pueda atender este caso.</p>
          ) : (
            <fieldset className="space-y-1">
              <legend className="sr-only">Personas que pueden atender el caso</legend>
              {candidatos.map(c => (
                <label key={c.employeeId}
                       className="flex items-center gap-3 min-h-11 md:min-h-0 py-1.5 text-sm text-ink-100 cursor-pointer">
                  <input type="radio" name={`designar-${casoId}`} value={c.employeeId}
                         checked={elegido === c.employeeId} onChange={() => setElegido(c.employeeId)} />
                  {c.nombre}
                </label>
              ))}
            </fieldset>
          )
        ) : (
          <ul className="space-y-2">
            {designados.map(d => (
              <li key={d.employeeId} className="flex items-center justify-between gap-3">
                <span className="text-sm text-ink-100 min-w-0 break-words">{d.nombre}</span>
                <Button variante="destructivo" aria-label={`Quitar a ${d.nombre}`} disabled={isPending}
                        onClick={() => ejecutar(() => quitarDesignadoDeCaso(casoId, d.employeeId), designados.length === 1)}
                        className={`${BOTON} shrink-0`}>
                  Quitar
                </Button>
              </li>
            ))}
          </ul>
        )}

        {error && <p role="alert" className="text-sm text-error-150">{error}</p>}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button variante="secundario" onClick={() => alCerrar()} className={BOTON}>Cancelar</Button>
          {modo === 'designar' && (
            <Button onClick={() => elegido && ejecutar(() => designarEnCaso(casoId, elegido))}
                    disabled={!elegido || isPending} className={BOTON}>
              Designar
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
