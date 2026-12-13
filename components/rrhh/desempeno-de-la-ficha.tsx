import Link from 'next/link'
import { ArrowRight, ClipboardList, Paperclip, ShieldAlert, TriangleAlert } from 'lucide-react'
import { ESCALA_MAX, EVALUACIONES_ANTERIORES_SOLO_LECTURA, type Conteo, type EstadoEvaluacion, type TipoAmonestacion } from '@/lib/rrhh/desempeno'
import type { AmonestacionResuelta, EvaluacionResuelta } from '@/lib/rrhh/desempeno-server'

/**
 * Desempeño y disciplina de la persona, en su ficha. Componente de SERVIDOR: sin estado ni acciones.
 *
 * Las evaluaciones anteriores son solo de consulta; amonestar vive en la pantalla de Desempeño. Esto es para VER, con el enlace a
 * donde se hace — la misma división que usan los procesos y las incapacidades en la ficha.
 */

const ESTADO: Record<EstadoEvaluacion, { label: string; chip: string }> = {
  borrador: { label: 'Borrador', chip: 'bg-ink-10 text-ink-40' },
  enviada:  { label: 'Pendiente de firma', chip: 'bg-warning-10 text-warning-150' },
  firmada:  { label: 'Firmada', chip: 'bg-success-10 text-success-150' },
}

const TIPO: Record<TipoAmonestacion, { label: string; chip: string }> = {
  verbal:     { label: 'Verbal',     chip: 'bg-info-10 text-info-150' },
  escrita:    { label: 'Escrita',    chip: 'bg-warning-10 text-warning-150' },
  suspension: { label: 'Suspensión', chip: 'bg-error-10 text-error-150' },
}

export function DesempenoDeLaFicha({
  evaluaciones,
  amonestaciones,
  historial,
  soloLectura = EVALUACIONES_ANTERIORES_SOLO_LECTURA,
}: {
  evaluaciones: EvaluacionResuelta[]
  amonestaciones: AmonestacionResuelta[]
  historial: { ventanaMeses: number; enVentana: Conteo; historico: Conteo }
  /** Con el flujo anterior en solo lectura nadie puede firmar: una enviada se muestra como sin completar. */
  soloLectura?: boolean
}) {
  const sinDescargo = amonestaciones.filter(a => !a.descargo).length

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="bg-ink-0 border border-brand-10 rounded-md">
        <header className="px-4 py-3 flex items-center justify-between gap-3 border-b border-brand-10">
          <div className="flex items-center gap-2 min-w-0">
            <ClipboardList className="w-4 h-4 text-brand-100 shrink-0" strokeWidth={2} aria-hidden />
            <h2 className="text-sm font-medium text-ink-100">
              {soloLectura ? 'Evaluaciones anteriores' : 'Evaluaciones'}
            </h2>
            {evaluaciones.length > 0 && (
              <span className="text-xs text-ink-40 tabular-nums">{evaluaciones.length}</span>
            )}
          </div>
          {(!soloLectura || evaluaciones.length > 0) && (
            <Link href="/portales/rrhh/desempeno"
                  className="text-xs text-brand-100 hover:text-brand-hover inline-flex items-center gap-1 shrink-0">
              {evaluaciones.length === 0 ? 'Crear una' : 'Ver todas'}
              <ArrowRight className="w-3 h-3" strokeWidth={2} aria-hidden />
            </Link>
          )}
        </header>

        {evaluaciones.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink-40">Sin evaluaciones.</p>
        ) : (
          <ul className="divide-y divide-brand-10">
            {evaluaciones.map(e => (
              <li key={e.id} className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm text-ink-100 tabular-nums">
                    {e.periodo}
                    {soloLectura && e.estado === 'enviada' ? (
                      <span className="text-xs px-2 py-0.5 rounded-full ml-2 border border-brand-20 text-ink-60">
                        Sin completar (flujo anterior)
                      </span>
                    ) : (
                      <span className={`text-xs px-2 py-0.5 rounded-full ml-2 ${ESTADO[e.estado].chip}`}>
                        {ESTADO[e.estado].label}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-ink-40 tabular-nums">
                    {e.progreso.respondidas} de {e.progreso.total} competencias
                    {e.firmada_el && ` · firmada ${e.firmada_el.slice(0, 10)}`}
                  </p>
                </div>
                <p className="text-sm text-ink-60 tabular-nums shrink-0">
                  {e.global.ok
                    ? <><strong className="text-ink-100">{e.global.valor}</strong> de {ESCALA_MAX}</>
                    : <span className="text-ink-40">Sin calificar</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="bg-ink-0 border border-brand-10 rounded-md">
        <header className="px-4 py-3 flex items-center justify-between gap-3 border-b border-brand-10">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 text-brand-100 shrink-0" strokeWidth={2} aria-hidden />
            <h2 className="text-sm font-medium text-ink-100">Amonestaciones</h2>
            {amonestaciones.length > 0 && (
              <span className="text-xs text-ink-40 tabular-nums">
                {historial.enVentana.total} en {historial.ventanaMeses} meses · {historial.historico.total} en total
              </span>
            )}
          </div>
          <Link href="/portales/rrhh/desempeno?ver=disciplina"
                className="text-xs text-brand-100 hover:text-brand-hover inline-flex items-center gap-1 shrink-0">
            Ver todas
            <ArrowRight className="w-3 h-3" strokeWidth={2} aria-hidden />
          </Link>
        </header>

        {sinDescargo > 0 && (
          <p className="px-4 py-2 bg-warning-10 text-xs text-warning-150 flex items-center gap-1.5 border-b border-warning-150/25">
            <TriangleAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
            {sinDescargo === 1
              ? 'Una amonestación sin el descargo de la persona.'
              : `${sinDescargo} amonestaciones sin el descargo de la persona.`}
          </p>
        )}

        {amonestaciones.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink-40">Sin amonestaciones.</p>
        ) : (
          <ul className="divide-y divide-brand-10">
            {amonestaciones.map(a => (
              <li key={a.id} className="px-4 py-2.5">
                <p className="text-sm text-ink-100 tabular-nums">
                  {a.fecha}
                  <span className={`text-xs px-2 py-0.5 rounded-full ml-2 ${TIPO[a.tipo].chip}`}>
                    {TIPO[a.tipo].label}
                  </span>
                  {a.dias_suspension > 0 && (
                    <span className="text-xs text-ink-40 ml-1.5">
                      {a.dias_suspension} {a.dias_suspension === 1 ? 'día' : 'días'}
                    </span>
                  )}
                  {a.documento_id && (
                    <Paperclip className="w-3 h-3 text-ink-40 inline-block ml-1.5 -mt-0.5"
                               strokeWidth={2} aria-label="Con constancia" />
                  )}
                </p>
                <p className="text-xs text-ink-40 mt-0.5 leading-relaxed">{a.motivo}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
