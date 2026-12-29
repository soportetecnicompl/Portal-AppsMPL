'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { TriangleAlert } from 'lucide-react'
import type { IncapacidadResuelta } from '@/lib/rrhh/incapacidades-server'
import { TIPOS_INCAPACIDAD, TIPOS_INCAPACIDAD_OFRECIDOS, type TipoIncapacidad } from '@/lib/rrhh/incapacidades'
import { puedeEditarIncapacidad } from '@/lib/rrhh/edicion'
import { editarIncapacidad } from '@/lib/rrhh/incapacidades-actions'
import { Button } from '@/components/ui/button'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'

const ETIQUETA: Record<TipoIncapacidad, string> = {
  enfermedad: 'Enfermedad',
  prenatal: 'Prenatal',
  postnatal: 'Postnatal',
  maternidad: 'Maternidad',
  riesgo_profesional: 'Riesgo profesional',
}

/**
 * Modificar una incapacidad. Gemelo de `ModalEditarSolicitud`, con dos diferencias.
 *
 * ── El diagnóstico sólo aparece para quien ya podría verlo ──
 * `verDiagnostico` viene del servidor y dice si la columna se pidió. Mostrar el campo vacío a una
 * jefatura, que no la recibe, la dejaría creyendo que nadie escribió un diagnóstico — y guardarlo
 * lo BORRARÍA, porque un `''` sí pisa. Se esconde el campo entero: lo que no se puede ver tampoco
 * se puede sobrescribir sin querer.
 *
 * ── No hay saldo que revalidar ──
 * Una incapacidad no consume días de vacaciones. Lo que sí se comprueba, en el servidor, es que el
 * rango nuevo no se traslape con otro caso.
 */
export function ModalEditarIncapacidad({
  incapacidad, miEmail, puedeEditar, onCerrar, onGuardado,
}: {
  incapacidad: IncapacidadResuelta
  miEmail: string
  puedeEditar: boolean
  onCerrar: () => void
  onGuardado: (mensaje: string) => void
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const permiso = puedeEditarIncapacidad(incapacidad.estado, {
    esPropia: incapacidad.registrado_por_email === miEmail,
    canEdit: puedeEditar,
  })
  const requiereJustificacion = permiso.ok && permiso.requiereJustificacion

  const [datos, setDatos] = useState({
    tipo: incapacidad.tipo,
    desde: incapacidad.desde,
    hasta: incapacidad.hasta,
    diasBoleta: incapacidad.dias_boleta === null ? '' : String(incapacidad.dias_boleta),
    medico: incapacidad.medico,
    centroMedico: incapacidad.centro_medico,
    diagnostico: incapacidad.diagnostico,
    notas: incapacidad.notas,
    justificacion: '',
  })

  function guardar() {
    setError(null)
    startTransition(async () => {
      const r = await editarIncapacidad(incapacidad.id, {
        tipo: datos.tipo,
        desde: datos.desde,
        hasta: datos.hasta,
        diasBoleta: datos.diasBoleta === '' ? null : Number(datos.diasBoleta),
        medico: datos.medico,
        centroMedico: datos.centroMedico,
        notas: datos.notas,
        // `undefined` cuando no se pudo ver: así el servidor no pisa lo que hubiera.
        diagnostico: incapacidad.verDiagnostico ? datos.diagnostico : undefined,
        justificacion: datos.justificacion,
      })
      if (!r.ok) { setError(r.error); return }
      onGuardado(
        incapacidad.estado === 'registrada'
          ? `Incapacidad modificada: ${r.dias} ${r.dias === 1 ? 'día hábil' : 'días hábiles'}.`
          : 'Incapacidad modificada.',
      )
      router.refresh()
    })
  }

  return (
    <div className="fixed inset-0 bg-black-100/40 flex items-center justify-center p-4 z-50"
         role="dialog" aria-modal="true" aria-label="Modificar incapacidad">
      <div className="bg-ink-0 rounded-md shadow-12 max-w-md w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
        <h3 className="text-subtitle text-brand-100">
          Modificar la incapacidad de {incapacidad.colaborador}
        </h3>

        {requiereJustificacion && (
          <div className="bg-warning-10 border border-warning-150/25 rounded-sm px-3 py-2.5 flex items-start gap-2">
            <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            <p className="text-xs text-ink-60 leading-relaxed">
              Esta incapacidad ya está <strong className="text-warning-200">registrada</strong>: sus
              días están en la planilla. Al guardar se revierten y se registran los del rango nuevo,
              y el cambio queda con tu nombre y tu motivo.
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="block text-ink-60 mb-1">Tipo</span>
            <select className={INP} value={datos.tipo}
                    onChange={e => setDatos({ ...datos, tipo: e.target.value as TipoIncapacidad })}>
              {/* El tipo que ya tenía sigue en la lista aunque hoy no se ofrezca en casos nuevos (maternidad). */}
              {TIPOS_INCAPACIDAD.filter(t => t === incapacidad.tipo || TIPOS_INCAPACIDAD_OFRECIDOS.includes(t)).map(t => <option key={t} value={t}>{ETIQUETA[t]}</option>)}
            </select>
          </label>

          <label className="text-sm">
            <span className="block text-ink-60 mb-1">
              Días según la boleta <span className="text-ink-40">(opcional)</span>
            </span>
            <input type="number" min={1} className={`${INP} tabular-nums`} value={datos.diasBoleta}
                   onChange={e => setDatos({ ...datos, diasBoleta: e.target.value })} />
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

          <label className="text-sm">
            <span className="block text-ink-60 mb-1">Médico</span>
            <input className={INP} value={datos.medico}
                   onChange={e => setDatos({ ...datos, medico: e.target.value })} />
          </label>

          <label className="text-sm">
            <span className="block text-ink-60 mb-1">Centro médico</span>
            <input className={INP} value={datos.centroMedico}
                   onChange={e => setDatos({ ...datos, centroMedico: e.target.value })} />
          </label>

          {incapacidad.verDiagnostico && (
            <label className="text-sm sm:col-span-2">
              <span className="block text-ink-60 mb-1">
                Diagnóstico <span className="text-ink-40">(opcional)</span>
              </span>
              <input className={INP} value={datos.diagnostico}
                     onChange={e => setDatos({ ...datos, diagnostico: e.target.value })} />
            </label>
          )}

          <label className="text-sm sm:col-span-2">
            <span className="block text-ink-60 mb-1">
              Notas <span className="text-ink-40">(opcional)</span>
            </span>
            <input className={INP} value={datos.notas}
                   onChange={e => setDatos({ ...datos, notas: e.target.value })} />
          </label>

          {requiereJustificacion && (
            <label className="text-sm sm:col-span-2">
              <span className="block text-ink-60 mb-1">Por qué se modifica</span>
              <textarea className={`${INP} h-16 resize-none`} value={datos.justificacion} autoFocus
                        onChange={e => setDatos({ ...datos, justificacion: e.target.value })}
                        placeholder="Queda en el registro de la incapacidad" />
            </label>
          )}
        </div>

        {error && (
          <p className="text-sm text-error-150 leading-relaxed bg-error-10 border border-error-150/25 rounded-sm px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-2 justify-end">
          <button onClick={onCerrar} className="min-h-11 md:min-h-0 px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
            Cancelar
          </button>
          <Button onClick={guardar} className="min-h-11 md:min-h-0"
                  disabled={isPending || (requiereJustificacion && !datos.justificacion.trim())}>
            {isPending ? 'Guardando…' : 'Guardar cambios'}
          </Button>
        </div>
      </div>
    </div>
  )
}
