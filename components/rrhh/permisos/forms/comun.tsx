'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { crearSolicitudGuiada, type OpcionesGuiadas } from '@/lib/rrhh/permisos-guiado/guiadas-actions'
import type { SolicitudGuiada } from '@/lib/rrhh/permisos-guiado/esquemas'
import type { TipoGuiado } from '@/lib/rrhh/permisos-guiado/etapas'
import { Button, clasesBoton } from '@/components/ui/button'

/** Lo que recibe cada formulario del paso 2. */
export type PropsForm = { opciones: OpcionesGuiadas; onVolver: () => void }

export const CAMPO =
  'w-full min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 bg-page text-base md:text-sm ' +
  'text-ink-100 outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand-100 transition-colors'
export const AREA =
  'w-full min-h-24 px-3 py-2 rounded-sm border border-brand-20 bg-page text-base md:text-sm ' +
  'text-ink-100 outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand-100 transition-colors'
export const ETIQUETA = 'block text-xs text-ink-60 mb-1'

const RUTA_VOLVER = '/portales/rrhh/mis-vacaciones'
const FALLO = 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.'

/** Quién aprueba cada tipo, en la voz del colaborador (spec §2). Sin jefe vigente resuelve RRHH. */
export function quienAprueba(tipo: TipoGuiado, tieneJefe: boolean): string {
  if (tipo === 'salida_trabajo') {
    return tieneJefe
      ? 'No necesita aprobación: avisa a tu jefe y se anota en tu calendario.'
      : 'No necesita aprobación: se anota en tu calendario.'
  }
  if (!tieneJefe) return 'Lo aprueba RRHH'
  return tipo === 'diligencia_personal'
    ? 'Solo lo aprueba tu jefe. RRHH lo ve como registro.'
    : 'Lo aprueba tu jefe y luego RRHH'
}

/**
 * Desde y hasta, para los tipos por días. Mover el inicio después del fin lleva el fin al inicio:
 * en el teléfono es más rápido que reabrir el otro calendario.
 */
export function CamposRango({ desde, hasta, onCambio, min }: {
  desde: string
  hasta: string
  onCambio: (rango: { desde: string; hasta: string }) => void
  min?: string
}) {
  const id = useId()
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label htmlFor={`${id}-desde`} className={ETIQUETA}>¿Desde qué día?</label>
        <input id={`${id}-desde`} type="date" required className={CAMPO} value={desde} min={min}
               onChange={e => {
                 const d = e.target.value
                 onCambio({ desde: d, hasta: hasta !== '' && d > hasta ? d : hasta })
               }} />
      </div>
      <div>
        <label htmlFor={`${id}-hasta`} className={ETIQUETA}>¿Hasta qué día?</label>
        <input id={`${id}-hasta`} type="date" required className={CAMPO} value={hasta} min={desde || min}
               onChange={e => onCambio({ desde, hasta: e.target.value })} />
      </div>
    </div>
  )
}

type Estado = 'pendiente' | 'registrada'

/**
 * El marco común de los cuatro formularios: título, campos, error, quién aprueba, Volver y Enviar;
 * y, tras un envío correcto, la confirmación en su lugar.
 *
 * Una sola llamada por envío: `enCurso` cierra el paso antes de que el estado deshabilite el botón
 * (dos toques seguidos llegan en el mismo tick). Un error deja todo lo escrito donde está: los
 * campos son del formulario, que no se desmonta. Si la acción lanza (red caída), se muestra un texto
 * fijo: nunca el de la excepción.
 */
export function MarcoForm({ tipo, titulo, opciones, onVolver, entrada, puedeEnviar, textoEnviar, children }: {
  tipo: TipoGuiado
  titulo: string
  opciones: OpcionesGuiadas
  onVolver: () => void
  /**
   * Lo que se manda, ya armado. El tipo de retorno solo NO frena una clave de más (TypeScript no
   * revisa claves sobrantes en el objeto que devuelve una función contextual): por eso cada
   * formulario escribe su objeto con `satisfies SolicitudGuiada` y claves explícitas, sin esparcir
   * otro objeto.
   */
  entrada: () => SolicitudGuiada
  puedeEnviar: boolean
  textoEnviar: string
  children: ReactNode
}) {
  const id = useId()
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [estado, setEstado] = useState<Estado | null>(null)
  const enCurso = useRef(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (enCurso.current || !puedeEnviar) return
    enCurso.current = true
    setEnviando(true)
    setError(null)
    try {
      const r = await crearSolicitudGuiada(entrada())
      if (r.ok) setEstado(r.estado)
      else setError(r.error)
    } catch {
      setError(FALLO)
    } finally {
      enCurso.current = false
      setEnviando(false)
    }
  }

  if (estado) return <Confirmacion estado={estado} tieneJefe={opciones.tieneJefe} />

  return (
    <form aria-labelledby={`${id}-titulo`} onSubmit={enviar}
          className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
      {/* tabIndex -1: el flujo le pasa el foco al abrir este paso. */}
      <h2 id={`${id}-titulo`} tabIndex={-1} className="text-sm font-medium text-ink-100 outline-none">{titulo}</h2>
      <fieldset disabled={enviando} className="space-y-4">
        {children}
      </fieldset>
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      <p className="text-xs text-ink-60">{quienAprueba(tipo, opciones.tieneJefe)}</p>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <Button tamano="md" variante="secundario" className="min-h-11 md:min-h-0 w-full sm:w-auto"
                onClick={onVolver} disabled={enviando}>
          Volver
        </Button>
        <Button tamano="md" type="submit" className="min-h-11 md:min-h-0 w-full sm:w-auto"
                cargando={enviando} disabled={!puedeEnviar}>
          {textoEnviar}
        </Button>
      </div>
    </form>
  )
}

/** Tras enviar: el estado en que quedó y el camino de vuelta. El título toma el foco para anunciarse. */
function Confirmacion({ estado, tieneJefe }: { estado: Estado; tieneJefe: boolean }) {
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titulo.current?.focus() }, [])

  const texto = estado === 'registrada'
    ? { titulo: 'Registrada', detalle: 'Quedó anotada en tu calendario.' }
    : { titulo: tieneJefe ? 'Enviada a tu jefe' : 'Enviada a RRHH', detalle: 'Te avisamos cuando se resuelva.' }

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md p-6 text-center space-y-3">
      <CheckCircle2 className="w-8 h-8 mx-auto text-brand-100" strokeWidth={1.5} aria-hidden />
      <h2 ref={titulo} tabIndex={-1} className="text-base font-medium text-ink-100 outline-none">
        {texto.titulo}
      </h2>
      <p className="text-sm text-ink-60">{texto.detalle}</p>
      <Link href={RUTA_VOLVER}
            className={clasesBoton({ tamano: 'md', className: 'min-h-11 md:min-h-0 w-full sm:w-auto' })}>
        Ir a Vacaciones y Permisos
      </Link>
    </section>
  )
}
