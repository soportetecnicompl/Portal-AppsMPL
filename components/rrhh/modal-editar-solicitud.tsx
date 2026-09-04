'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { TriangleAlert } from 'lucide-react'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'
import { TIPOS_SOLICITABLES, metaTipoAusencia, type TipoSolicitable } from '@/lib/rrhh/estados-solicitud'
import { puedeEditarSolicitud } from '@/lib/rrhh/edicion'
import { editarSolicitud } from '@/lib/rrhh/solicitudes-actions'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'

/**
 * Modificar una solicitud.
 *
 * ── Por qué la justificación aparece o no ──
 * La decide `puedeEditarSolicitud`, la MISMA función pura que valida el servidor. Acá no hay un
 * `if (estado === 'aprobada')`: si lo hubiera, serían dos reglas que pueden separarse, y la de la
 * pantalla es la que la gente ve.
 *
 * Cuando hace falta, el aviso dice POR QUÉ hace falta —los días ya están en la planilla— en vez de
 * pedir un campo obligatorio sin explicación. Es la diferencia entre una regla y un trámite.
 */
export function ModalEditarSolicitud({
  solicitud, miEmail, puedeEditar, puedeAprobar, anticipacion, onCerrar, onGuardado,
}: {
  solicitud: SolicitudConPersona
  miEmail: string
  puedeEditar: boolean
  /** Quien aprueba es quien puede autorizar que una fecha llegue sin la anticipación mínima. */
  puedeAprobar: boolean
  anticipacion: { dias: number; unidad: string; primerDia: string } | null
  onCerrar: () => void
  onGuardado: (mensaje: string) => void
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const permiso = puedeEditarSolicitud(solicitud.estado, {
    esPropia: solicitud.solicitante_email === miEmail,
    canEdit: puedeEditar,
  })
  const requiereJustificacion = permiso.ok && permiso.requiereJustificacion

  const [datos, setDatos] = useState({
    tipo: solicitud.tipo as TipoSolicitable,
    desde: solicitud.desde,
    hasta: solicitud.hasta,
    motivo: solicitud.motivo,
    justificacion: '',
    // Se arranca con la excepción que ya tenía: mover el rango un día dentro de la misma urgencia
    // no debería obligar a reescribir el motivo. Pero se vuelve a VALIDAR contra las fechas
    // nuevas, así que si el cambio ya cumple la política el servidor la borra.
    excepcionAnticipacion: solicitud.excepcion_anticipacion,
  })

  /*
    La misma comparación que en el formulario de alta: sólo las vacaciones tienen mínimo, y son dos
    textos ISO, así que no hay aritmética de fechas en el navegador.
  */
  const necesitaExcepcion =
    anticipacion !== null && puedeAprobar && datos.tipo === 'vacaciones' &&
    datos.desde !== '' && datos.desde < anticipacion.primerDia

  function guardar() {
    setError(null)
    startTransition(async () => {
      const r = await editarSolicitud(solicitud.id, datos)
      if (!r.ok) { setError(r.error); return }
      onGuardado(
        `Solicitud modificada: ${r.dias} ${r.dias === 1 ? 'día hábil' : 'días hábiles'}.`,
      )
      router.refresh()
    })
  }

  return (
    <div className="fixed inset-0 bg-black-100/40 flex items-center justify-center p-4 z-50"
         role="dialog" aria-modal="true" aria-label="Modificar solicitud">
      <div className="bg-ink-0 rounded-md shadow-12 max-w-md w-full p-5 space-y-3">
        <h3 className="text-subtitle text-brand-100">
          Modificar la solicitud de {solicitud.colaborador}
        </h3>

        {requiereJustificacion && (
          <div className="bg-warning-10 border border-warning-150/25 rounded-sm px-3 py-2.5 flex items-start gap-2">
            <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            <p className="text-xs text-ink-60 leading-relaxed">
              Esta solicitud ya está <strong className="text-warning-200">aprobada</strong>: sus{' '}
              {solicitud.dias_habiles} días están en la planilla y el saldo ya los descontó. Al
              guardar se revierten y se registran los del rango nuevo, y el cambio queda con tu
              nombre y tu motivo.
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">
            <span className="block text-ink-60 mb-1">Tipo</span>
            <select className={INP} value={datos.tipo}
                    onChange={e => setDatos({ ...datos, tipo: e.target.value as TipoSolicitable })}>
              {TIPOS_SOLICITABLES.map(t => (
                <option key={t} value={t}>{metaTipoAusencia(t).label}</option>
              ))}
            </select>
          </label>

          <label className="text-sm">
            <span className="block text-ink-60 mb-1">Desde</span>
            <input type="date" className={INP} value={datos.desde}
                   onChange={e => setDatos({ ...datos, desde: e.target.value })} />
          </label>

          <label className="text-sm">
            <span className="block text-ink-60 mb-1">Hasta</span>
            <input type="date" className={INP} value={datos.hasta}
                   onChange={e => setDatos({ ...datos, hasta: e.target.value })} />
          </label>

          <label className="text-sm sm:col-span-2">
            <span className="block text-ink-60 mb-1">
              Motivo <span className="text-ink-40">(opcional)</span>
            </span>
            <input className={INP} value={datos.motivo}
                   onChange={e => setDatos({ ...datos, motivo: e.target.value })} />
          </label>

          {necesitaExcepcion && (
            <label className="text-sm sm:col-span-2">
              <span className="block text-ink-60 mb-1">
                Por qué se autoriza sin la anticipación mínima
              </span>
              <input className={INP} value={datos.excepcionAnticipacion}
                     onChange={e => setDatos({ ...datos, excepcionAnticipacion: e.target.value })}
                     placeholder={`Se piden con ${anticipacion!.dias} ${anticipacion!.unidad} de anticipación`} />
            </label>
          )}

          {requiereJustificacion && (
            <label className="text-sm sm:col-span-2">
              <span className="block text-ink-60 mb-1">Por qué se modifica</span>
              <textarea className={`${INP} h-16 resize-none`} value={datos.justificacion} autoFocus
                        onChange={e => setDatos({ ...datos, justificacion: e.target.value })}
                        placeholder="Queda en el registro de la solicitud" />
            </label>
          )}
        </div>

        {error && (
          <p className="text-sm text-error-150 leading-relaxed bg-error-10 border border-error-150/25 rounded-sm px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-2 justify-end">
          <button onClick={onCerrar} className="px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
            Cancelar
          </button>
          <button onClick={guardar}
                  disabled={isPending || (requiereJustificacion && !datos.justificacion.trim())}
                  className="px-4 py-2 rounded-sm bg-brand-100 text-ink-0 text-sm font-semibold hover:bg-brand-hover disabled:opacity-50 transition-colors">
            {isPending ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </div>
  )
}
