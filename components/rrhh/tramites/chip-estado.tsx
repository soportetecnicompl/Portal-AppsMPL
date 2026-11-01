import { ESTADO_TRAMITE_META, type EstadoTramite } from '@/lib/rrhh/tramites/tipos'

/** El estado de un trámite. El color acompaña; lo que dice el estado es siempre el texto. */
export function ChipEstado({ estado }: { estado: EstadoTramite }) {
  const m = ESTADO_TRAMITE_META[estado]
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium shrink-0 ${m.bg} ${m.color}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} aria-hidden />
      {m.label}
    </span>
  )
}
