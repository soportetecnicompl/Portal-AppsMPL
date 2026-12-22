import type { Proceso } from '@/lib/rrhh/procesos-server'

/**
 * El chip de la fecha de ingreso o salida de un proceso. Lo comparten la lista de RRHH y la
 * pantalla «Altas» de IT: los mismos colores y la misma lógica en los dos lados.
 *
 * Un proceso vencido —la persona ya entró y su equipo no está listo— se marca en rojo. Es la
 * única urgencia real de esas pantallas.
 */
export function FechaChip({ fechaObjetivo, diasRestantes: d, tipo, cerrado = false, hoy }: {
  fechaObjetivo: string | null
  diasRestantes: number | null
  tipo: Proceso['tipo']
  cerrado?: boolean
  hoy: string
}) {
  const chip = 'text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap'
  if (!fechaObjetivo) return <span className={`${chip} bg-ink-10 text-ink-40`}>Sin fecha</span>

  const alta = tipo === 'onboarding'
  const verbo = alta ? 'Ingresa' : 'Sale'
  const pasado = alta ? 'Ingresó' : 'Salió'

  if (d === null || cerrado) return <span className={`${chip} bg-ink-10 text-ink-60`}>{fechaObjetivo}</span>
  if (d < 0) {
    const n = Math.abs(d)
    return <span className={`${chip} bg-error-10 text-error-150`}>{pasado} hace {n} {n === 1 ? 'día' : 'días'}</span>
  }
  if (d === 0) return <span className={`${chip} bg-error-10 text-error-150`}>{verbo} HOY</span>
  return (
    <span className={`${chip} ${d <= 3 ? 'bg-warning-10 text-warning-150' : 'bg-ink-10 text-ink-60'}`}>
      {verbo} en {d} {d === 1 ? 'día' : 'días'}
      {/* `hoy` viene del servidor: la barra no cambia porque alguien mueva el reloj de su máquina. */}
      <span className="sr-only"> (calculado al {hoy})</span>
    </span>
  )
}
