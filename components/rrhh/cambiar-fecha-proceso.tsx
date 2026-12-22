'use client'
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarDays, Info, Loader2 } from 'lucide-react'
import { cambiarFechaProceso } from '@/lib/rrhh/procesos-actions'

// El mismo estilo que los campos de `tarea-subida.tsx`: 44 px de alto y 16 px de texto en móvil.
const INP = 'px-3 py-2 min-h-11 md:min-h-0 rounded-sm border border-brand-20 bg-page text-base md:text-sm text-ink-100 outline-none focus:border-brand transition-colors'
const BTN = 'min-h-11 md:min-h-0 px-3 py-2 rounded-sm text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed'

interface Props {
  procesoId: string
  fechaObjetivo: string | null
  puedeEditar: boolean
  /** Vista de varias empresas a la vez: ahí el módulo es de solo lectura. */
  consolidado: boolean
  /** Un proceso completado o cancelado no cambia de fecha. */
  cerrado: boolean
  /** Es un ingreso y a IT todavía le quedan tareas: el servidor le avisa por correo. */
  avisaAIt: boolean
}

/**
 * Cambiar la fecha de ingreso o de salida de un proceso abierto desde su detalle.
 *
 * Las reglas (permiso, ámbito, proceso abierto, fecha válida, aviso a IT, bitácora) las aplica
 * `cambiarFechaProceso` en el servidor; acá solo se decide qué se muestra. Se permite una fecha
 * pasada a propósito: RRHH puede estar corrigiendo una fecha mal anotada.
 */
export function CambiarFechaProceso({ procesoId, fechaObjetivo, puedeEditar, consolidado, cerrado, avisaAIt }: Props) {
  const router = useRouter()
  const idCampo = useId()
  const [editando, setEditando] = useState(false)
  const [fecha, setFecha] = useState(fechaObjetivo ?? '')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  if (!puedeEditar || cerrado) return null
  if (consolidado) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-info-150 basis-full" role="note">
        <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
        Elige una sola empresa en el selector para cambiar la fecha.
      </p>
    )
  }

  function abrir() {
    setFecha(fechaObjetivo ?? '')
    setError(null)
    setEditando(true)
  }

  async function guardar() {
    if (!fecha) {
      setError('Elige una fecha.')
      return
    }
    setGuardando(true)
    setError(null)
    try {
      const r = await cambiarFechaProceso(procesoId, fecha)
      if (!r.ok) {
        setError(r.error)
        return
      }
      setEditando(false)
      router.refresh()
    } catch {
      setError('No se pudo cambiar la fecha. Revisa tu conexión e intenta de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  if (!editando) {
    return (
      <button type="button" onClick={abrir}
        className={`${BTN} border border-brand-20 text-brand-100 hover:bg-brand-10`}>
        <CalendarDays className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
        Cambiar fecha
      </button>
    )
  }

  return (
    <div className="basis-full space-y-2 mt-1">
      <div className="flex flex-col gap-1">
        <label htmlFor={idCampo} className="text-xs font-semibold text-ink-100">Nueva fecha</label>
        <div className="flex flex-wrap items-center gap-2">
          <input id={idCampo} type="date" value={fecha} onChange={e => { setFecha(e.target.value); setError(null) }}
            className={INP + ' w-full sm:w-44'} />
          <button type="button" onClick={guardar} disabled={guardando}
            className={`${BTN} bg-brand text-white hover:bg-brand-hover`}>
            {guardando && <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2} aria-hidden />}
            Guardar fecha
          </button>
          <button type="button" onClick={() => setEditando(false)} disabled={guardando}
            className={`${BTN} border border-brand-20 text-brand-100 hover:bg-brand-10`}>
            Cancelar
          </button>
        </div>
      </div>
      {avisaAIt && (
        <p className="text-xs text-ink-60">
          IT recibirá un aviso por correo con la nueva fecha, porque todavía le quedan tareas.
        </p>
      )}
      {error && <p role="alert" className="text-xs text-error-150">{error}</p>}
    </div>
  )
}
