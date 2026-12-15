/**
 * El punto de novedad sobre el borde de un ícono circular: avisa de que HAY algo que atender.
 *
 * Solo se pinta con `novedades > 0`; sin ellas no hay punto, porque un punto siempre encendido
 * deja de significar algo. Va con texto para lectores de pantalla ("3 novedades"): un círculo de
 * color no dice nada a quien no lo ve.
 *
 * El padre tiene que ser `relative` (el círculo del ícono). `sobreFondoDeAcento` lo pinta blanco
 * para las tarjetas destacadas, donde un punto de acento sobre fondo de acento no se vería.
 */
export function PuntoNovedad({ novedades = 0, className = 'top-0 right-0.5 w-2.5 h-2.5', sobreFondoDeAcento = false }: {
  novedades?: number
  className?: string
  sobreFondoDeAcento?: boolean
}) {
  if (!(novedades > 0)) return null
  return (
    <span
      className={`absolute rounded-full ring-2 ${sobreFondoDeAcento ? 'bg-ink-0 ring-accent' : 'bg-accent ring-ink-0'} ${className}`}
    >
      <span className="sr-only">{novedades === 1 ? '1 novedad' : `${novedades} novedades`}</span>
    </span>
  )
}
