/** Piezas visuales compartidas por «Mis evaluaciones» y el cuestionario. Apto para cliente. */

export const iniciales = (nombre: string) =>
  nombre.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('') || '?'

/**
 * Anillo de progreso. El SVG es decorativo para el árbol de accesibilidad solo si alguien más lo
 * explica; acá es `role="img"` con su propio texto equivalente en `etiqueta`.
 */
export function Anillo({ valor, total, tamano, grosor, etiqueta, children }: {
  valor: number; total: number; tamano: number; grosor: number; etiqueta: string; children?: React.ReactNode
}) {
  const r = (tamano - grosor) / 2
  const c = 2 * Math.PI * r
  const fraccion = total > 0 ? Math.min(1, Math.max(0, valor / total)) : 0
  const completo = total > 0 && valor >= total
  return (
    <div role="img" aria-label={etiqueta} className="relative shrink-0" style={{ width: tamano, height: tamano }}>
      <svg width={tamano} height={tamano} viewBox={`0 0 ${tamano} ${tamano}`} className="-rotate-90" aria-hidden>
        <circle cx={tamano / 2} cy={tamano / 2} r={r} fill="none" strokeWidth={grosor} className="stroke-brand-10" />
        <circle
          cx={tamano / 2} cy={tamano / 2} r={r} fill="none" strokeWidth={grosor} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - fraccion)}
          className={completo ? 'stroke-success-150' : 'stroke-brand'}
        />
      </svg>
      {children && <div className="absolute inset-0 flex items-center justify-center" aria-hidden>{children}</div>}
    </div>
  )
}
