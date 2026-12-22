'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, X } from 'lucide-react'
import {
  aprobarComoJefe, aprobarComoRrhh, confirmarSueldo, rechazarGuiada,
} from '@/lib/rrhh/permisos-guiado/etapas-actions'
import type { AccionesSolicitud } from '@/lib/rrhh/permisos-guiado/acciones'
import { TEXTO_SUELDO } from '@/lib/rrhh/permisos-guiado/presentacion'
import { CancelarSolicitud } from '@/components/rrhh/permisos/cancelar-solicitud'
import { Button } from '@/components/ui/button'

type Sueldo = 'con_sueldo' | 'sin_sueldo'
type Abierto = 'aprobar' | 'rechazar' | 'sueldo' | null

const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

/**
 * Los botones de una solicitud guiada (`flujo = 2`) en la bandeja. No decide nada: pinta lo que el
 * servidor calculó en `acciones` (ver lib/rrhh/permisos-guiado/acciones.ts) y cada acción vuelve a
 * validar. El error de la acción se muestra tal cual.
 */
export function AccionesGuiadas({ solicitud, acciones, etiquetaAprobar }: {
  solicitud: {
    id: string
    colaborador: string
    sueldo_propuesto?: Sueldo | null
    sueldo_confirmado?: Sueldo | null
  }
  acciones: AccionesSolicitud
  /** Cambia el texto de «Aprobar» en la etapa del jefe (p. ej. «Aprobar y pasar a RRHH»). */
  etiquetaAprobar?: string
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [abierto, setAbierto] = useState<Abierto>(null)
  const [error, setError] = useState<string | null>(null)
  const [motivo, setMotivo] = useState('')
  const [sueldo, setSueldo] = useState<Sueldo>('con_sueldo')

  const tiene = (a: AccionesSolicitud['acciones'][number]) => acciones.acciones.includes(a)
  const etapa = tiene('aprobar_rrhh') ? 'rrhh' : 'jefe'
  const nombre = solicitud.colaborador
  // RRHH puede cambiar un sueldo ya confirmado (spec §10b.4): el botón lo dice.
  const yaConfirmado = solicitud.sueldo_confirmado != null

  function abrir(cual: Exclude<Abierto, null>) {
    setError(null)
    // Parte de lo confirmado, si no de lo propuesto por el jefe, si no "con sueldo" (el jefe, que
    // propone primero, siempre arranca con sueldo).
    setSueldo(solicitud.sueldo_confirmado ?? solicitud.sueldo_propuesto ?? 'con_sueldo')
    setAbierto(cual)
  }

  function ejecutar(accion: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError(null)
    startTransition(async () => {
      const r = await accion()
      if (!r.ok) { setError(r.error); return }
      setAbierto(null)
      setMotivo('')
      router.refresh()
    })
  }

  function aprobar() {
    const valor = acciones.sueldoAlAprobar ? sueldo : undefined
    ejecutar(() => etapa === 'rrhh' ? aprobarComoRrhh(solicitud.id, valor) : aprobarComoJefe(solicitud.id, valor))
  }

  const conSueldo = (abierto === 'aprobar' && acciones.sueldoAlAprobar !== null) || abierto === 'sueldo'

  return (
    <div className="basis-full space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {(tiene('aprobar_jefe') || tiene('aprobar_rrhh')) && (
          <Button tamano="tactil" onClick={() => abrir('aprobar')} disabled={isPending}
            icono={<Check className="w-4 h-4" strokeWidth={2.5} aria-hidden />}
            aria-label={`Aprobar ${etapa === 'rrhh' ? 'en RRHH' : 'como jefe'} la solicitud de ${nombre}`}>
            {etapa === 'rrhh' ? 'Aprobar en RRHH' : (etiquetaAprobar ?? 'Aprobar')}
          </Button>
        )}
        {tiene('rechazar') && (
          <Button tamano="tactil" variante="destructivo" onClick={() => abrir('rechazar')} disabled={isPending}
            icono={<X className="w-4 h-4" strokeWidth={2.5} aria-hidden />}
            aria-label={`Rechazar la solicitud de ${nombre}`}>
            Rechazar
          </Button>
        )}
        {tiene('confirmar_sueldo') && (
          <Button tamano="tactil" variante="secundario" onClick={() => abrir('sueldo')} disabled={isPending}
            aria-label={`${yaConfirmado ? 'Cambiar' : 'Confirmar'} el sueldo de la solicitud de ${nombre}`}>
            {yaConfirmado ? 'Cambiar sueldo' : 'Confirmar sueldo'}
          </Button>
        )}
        {tiene('cancelar') && <CancelarSolicitud solicitudId={solicitud.id} flujo={2} />}
      </div>

      {abierto && (
        <div className="bg-page border border-brand-10 rounded-md p-3 space-y-3">
          {conSueldo && (
            <fieldset role="radiogroup" aria-label="Con o sin sueldo" className="flex flex-wrap gap-2">
              {(['con_sueldo', 'sin_sueldo'] as const).map(v => (
                <label key={v}
                  className="min-h-11 md:min-h-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border border-brand-20 text-sm text-ink-100 cursor-pointer">
                  <input type="radio" name={`sueldo-${solicitud.id}`} value={v}
                    checked={sueldo === v} onChange={() => setSueldo(v)} />
                  {TEXTO_SUELDO[v]}
                </label>
              ))}
            </fieldset>
          )}
          {abierto === 'rechazar' && (
            <textarea className={`${INP} h-20 resize-none`} value={motivo} aria-label="Motivo del rechazo"
              placeholder="Motivo del rechazo" onChange={e => setMotivo(e.target.value)} />
          )}
          <div className="flex flex-wrap gap-2 justify-end">
            <Button tamano="tactil" variante="secundario" onClick={() => { setAbierto(null); setError(null) }}
              disabled={isPending}>
              Volver
            </Button>
            {abierto === 'aprobar' && (
              <Button tamano="tactil" onClick={aprobar} disabled={isPending} cargando={isPending}>
                Confirmar la aprobación
              </Button>
            )}
            {abierto === 'rechazar' && (
              <Button tamano="tactil" variante="destructivo" disabled={isPending} cargando={isPending}
                onClick={() => ejecutar(() => rechazarGuiada(solicitud.id, motivo))}>
                Confirmar el rechazo
              </Button>
            )}
            {abierto === 'sueldo' && (
              <Button tamano="tactil" disabled={isPending} cargando={isPending}
                onClick={() => ejecutar(() => confirmarSueldo(solicitud.id, sueldo))}>
                Guardar el sueldo
              </Button>
            )}
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
    </div>
  )
}
