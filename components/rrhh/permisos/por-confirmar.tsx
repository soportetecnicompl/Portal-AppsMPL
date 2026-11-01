import { TriangleAlert } from 'lucide-react'
import { metaTipoAusencia } from '@/lib/rrhh/estados-solicitud'
import type { ConfirmacionPendiente } from '@/lib/rrhh/permisos-guiado/pendientes'

const NO_SE_PUDO = 'No se pudo leer lo que espera a RRHH. El resto de la bandeja sí está al día: recarga en un momento.'

/**
 * Lo que espera a RRHH en los permisos guiados (`getConfirmacionesPendientes`): una diligencia es
 * "sueldo por confirmar"; cualquier otro tipo, la etapa de RRHH. Si la lectura falló, un aviso fijo
 * y la bandeja sigue. Los botones están en la fila de cada solicitud.
 */
export function PorConfirmar({ resultado }: {
  resultado: { ok: true; items: ConfirmacionPendiente[] } | { ok: false }
}) {
  if (!resultado.ok) {
    return (
      <p role="alert" className="flex items-start gap-2 bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 text-sm text-ink-60">
        <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        {NO_SE_PUDO}
      </p>
    )
  }
  if (resultado.items.length === 0) return null

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md">
      <h2 className="px-4 py-3 border-b border-brand-10 text-xs font-semibold uppercase tracking-wide text-brand-60">
        Por confirmar en RRHH
      </h2>
      <ul className="divide-y divide-brand-10">
        {resultado.items.map(c => (
          <li key={c.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="text-ink-100 min-w-0 break-words">{c.colaborador}</span>
            <span className="text-xs text-ink-60">{metaTipoAusencia(c.tipo).label} · {c.dia}</span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-info-10 text-info-150">
              {c.tipo === 'diligencia_personal' ? 'Sueldo por confirmar' : 'Etapa de RRHH'}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
