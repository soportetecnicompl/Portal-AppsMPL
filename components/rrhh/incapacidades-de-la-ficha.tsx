import Link from 'next/link'
import { ArrowRight, HeartPulse, Paperclip, TriangleAlert } from 'lucide-react'
import type { TipoIncapacidad } from '@/lib/rrhh/incapacidades'
import type { IncapacidadResuelta } from '@/lib/rrhh/incapacidades-server'

/**
 * Las incapacidades de la persona, en su ficha. Componente de SERVIDOR: sin estado ni acciones.
 *
 * Registrar y anular viven en la pantalla de incapacidades, no acá. Es la misma división que usan
 * los procesos en la ficha: esto es para VER, con el enlace a donde se hace.
 *
 * El reparto que se muestra es el derivado del parámetro vigente a la fecha de cada caso — o el
 * motivo por el que no hay reparto. Nunca un número sin respaldo.
 */

const LABEL: Record<TipoIncapacidad, string> = {
  enfermedad: 'Enfermedad',
  prenatal: 'Prenatal',
  postnatal: 'Postnatal',
  maternidad: 'Maternidad',
  riesgo_profesional: 'Riesgo profesional',
}

export function IncapacidadesDeLaFicha({
  incapacidades,
}: {
  incapacidades: IncapacidadResuelta[]
}) {
  const vigentes = incapacidades.filter(i => i.estado === 'registrada')
  const incompletas = vigentes.filter(i => i.diasIncompletos).length
  const diasHabiles = vigentes.reduce((n, i) => n + i.conteo.habiles, 0)

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md">
      <header className="px-4 py-3 flex items-center justify-between gap-3 border-b border-brand-10">
        <div className="flex items-center gap-2 min-w-0">
          <HeartPulse className="w-4 h-4 text-brand-100 shrink-0" strokeWidth={2} aria-hidden />
          <h2 className="text-sm font-medium text-ink-100">Incapacidades</h2>
          {vigentes.length > 0 && (
            <span className="text-xs text-ink-40 tabular-nums">
              {vigentes.length} {vigentes.length === 1 ? 'caso' : 'casos'} · {diasHabiles}{' '}
              {diasHabiles === 1 ? 'día hábil' : 'días hábiles'}
            </span>
          )}
        </div>
        <Link href="/portales/rrhh/incapacidades"
              className="text-xs text-brand-100 hover:text-brand-hover inline-flex items-center gap-1 shrink-0">
          {vigentes.length === 0 ? 'Registrar una' : 'Ver todas'}
          <ArrowRight className="w-3 h-3" strokeWidth={2} aria-hidden />
        </Link>
      </header>

      {incompletas > 0 && (
        <p className="px-4 py-2 bg-error-10 text-xs text-error-150 flex items-center gap-1.5 border-b border-error-150/25">
          <TriangleAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {incompletas === 1
            ? 'Una incapacidad tiene menos días registrados de los que le corresponden.'
            : `${incompletas} incapacidades tienen menos días registrados de los que les corresponden.`}
        </p>
      )}

      {vigentes.length === 0 ? (
        <p className="px-4 py-3 text-sm text-ink-40">
          Sin incapacidades registradas.
        </p>
      ) : (
        <ul className="divide-y divide-brand-10">
          {vigentes.map(i => (
            <li key={i.id} className="px-4 py-2.5 flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <p className="text-sm text-ink-100 tabular-nums">
                  {i.desde} al {i.hasta}
                  <span className="text-ink-40"> · {LABEL[i.tipo]}</span>
                  {i.boleta_documento_id && (
                    <Paperclip className="w-3 h-3 text-ink-40 inline-block ml-1.5 -mt-0.5"
                               strokeWidth={2} aria-label="Con boleta" />
                  )}
                </p>
                <p className="text-xs text-ink-40 tabular-nums">
                  {i.conteo.calendario} calendario · {i.conteo.habiles} hábiles
                  {i.medico && ` · ${i.medico}`}
                </p>
              </div>
              <p className="text-xs text-ink-60 tabular-nums shrink-0 text-right">
                {i.reparto.ok ? (
                  <>Patrono {i.reparto.patrono} · IHSS {i.reparto.ihss}</>
                ) : (
                  <span className="text-ink-40">Reparto sin calcular</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
