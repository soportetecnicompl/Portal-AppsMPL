import Link from 'next/link'
import { metaTipoAusencia } from '@/lib/rrhh/estados-solicitud'
import { rangoCorto } from '@/lib/rrhh/solicitudes-recientes'
import type { AccionesSolicitud } from '@/lib/rrhh/permisos-guiado/acciones'
import type { PorResolverEquipo, FilaEquipo } from '@/lib/rrhh/por-resolver-equipo'
import { AccionesGuiadas } from '@/components/rrhh/permisos/acciones-guiadas'

/**
 * «Por resolver de tu equipo»: lo que la jefatura tiene que decidir, arriba de su Inicio y con los
 * botones en la misma fila. Aprobar pasa la solicitud a RRHH sin que nadie más tenga que
 * encaminarla; rechazar pide el motivo.
 *
 * Los botones son los de la bandeja (`AccionesGuiadas`): cada acción vuelve a validar en el
 * servidor. Sin nada que resolver ni nada en la bandeja, la franja no aparece.
 */
export function PorResolverEquipoView<T extends FilaEquipo & {
  sueldo_propuesto?: 'con_sueldo' | 'sin_sueldo' | null
  sueldo_confirmado?: 'con_sueldo' | 'sin_sueldo' | null
}>({ datos, acciones }: {
  datos: PorResolverEquipo<T>
  acciones: Record<string, AccionesSolicitud>
}) {
  const { items, enBandeja } = datos
  if (items.length === 0 && enBandeja === 0) return null

  return (
    <section aria-labelledby="por-resolver-equipo" className="bg-warning-10/50 border border-warning-150/25 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-warning-150/25 flex items-center justify-between gap-3">
        <h2 id="por-resolver-equipo" className="text-sm font-semibold text-brand-100">
          Por resolver de tu equipo
          <span className="ml-2 text-xs font-semibold text-warning-150">{items.length + enBandeja}</span>
        </h2>
      </div>
      <ul className="divide-y divide-warning-150/15">
        {items.map(({ solicitud: s, pasaARrhh, diasEsperando }) => (
          <li key={s.id} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink-100">
                <span className="font-semibold">{s.colaborador}</span>
                <span className="text-ink-60"> · {metaTipoAusencia(s.tipo).label} · {rangoCorto(s.desde, s.hasta)}</span>
                {s.dias_habiles !== null && (
                  <span className="text-ink-60 tabular-nums"> · {s.dias_habiles} {s.dias_habiles === 1 ? 'día' : 'días'}</span>
                )}
              </p>
              <p className="text-xs text-ink-60 mt-0.5">
                {diasEsperando === 0 ? 'Llegó hoy' : `Espera tu respuesta hace ${diasEsperando} ${diasEsperando === 1 ? 'día' : 'días'}`}
                {!pasaARrhh && ' · queda resuelta contigo'}
              </p>
            </div>
            <AccionesGuiadas
              solicitud={s}
              acciones={acciones[s.id]!}
              etiquetaAprobar={pasaARrhh ? 'Aprobar y pasar a RRHH' : 'Aprobar'}
            />
          </li>
        ))}
      </ul>
      {enBandeja > 0 && (
        <p className="px-4 py-2.5 text-sm text-ink-60 border-t border-warning-150/15">
          {enBandeja === 1 ? 'Otra solicitud se resuelve' : `Otras ${enBandeja} solicitudes se resuelven`} en{' '}
          <Link href="/portales/rrhh/vacaciones" className="font-semibold text-accent hover:underline">la bandeja de solicitudes</Link>.
        </p>
      )}
    </section>
  )
}
