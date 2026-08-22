import { minutosHabilesEntre, sumarMinutosHabiles } from './sla-horario'
import type { Ticket, TicketPriority } from './types'

/**
 * El SLA de los tickets, en HORAS LABORALES.
 *
 * No son horas de reloj: el plazo corre de lunes a viernes de 8:30 a 17:30 y se detiene en los
 * feriados. La aritmética está en `sla-horario.ts`; acá vive lo que significa cada plazo y cómo se
 * rotula. Ver el issue #13.
 *
 * Con la jornada de nueve horas, los plazos de abajo equivalen a: crítica el mismo día, alta un día
 * hábil, media tres, baja ocho. Los números se dejaron como estaban a propósito, para que este
 * cambio mueva una sola cosa —el reloj— y no también la política.
 *
 * ── Los feriados son un parámetro obligatorio ──
 * No hay valor por defecto. Un `feriados = new Set()` opcional habría dejado que cualquier
 * consumidor nuevo calculara en horas de reloj sin enterarse; así el compilador obliga a decidir de
 * dónde salen. Los trae `getFeriados()` y bajan desde la página como props.
 */
export const SLA_HOURS: Record<TicketPriority, number> = {
  critica: 2,
  alta:    8,
  media:   24,
  baja:    72,
}

export type SlaStatus = 'ok' | 'warning' | 'breached'

export interface SlaInfo {
  status: SlaStatus
  /**
   * Lo que queda del plazo, en milisegundos de tiempo HÁBIL (negativo si ya venció). No es una
   * diferencia de reloj: un viernes a las 5pm con 30 minutos de plazo dice 30 minutos, aunque falten
   * tres días de calendario para que se agoten.
   */
  remainingMs: number
  label: string
  resolvedOnTime?: boolean
}

/**
 * `ahora` se inyecta para que los tests no dependan del día en que corren: con el reloj laboral, un
 * "hace 23 horas" significa cosas distintas un martes y un domingo.
 */
export function getSlaInfo(
  ticket: Ticket,
  feriados: ReadonlySet<string>,
  ahora: number = Date.now(),
): SlaInfo {
  const totalMin = SLA_HOURS[ticket.priority] * 60
  const vence = sumarMinutosHabiles(Date.parse(ticket.created_at), totalMin, feriados)

  if (ticket.status === 'resuelto' || ticket.status === 'cancelado') {
    const resuelto = ticket.resolved_at ? Date.parse(ticket.resolved_at) : ahora
    const aTiempo = resuelto <= vence
    const margenMin = aTiempo
      ? minutosHabilesEntre(resuelto, vence, feriados)
      : -minutosHabilesEntre(vence, resuelto, feriados)

    return {
      status: aTiempo ? 'ok' : 'breached',
      remainingMs: margenMin * 60_000,
      label: aTiempo ? 'Resuelto en SLA' : 'Resuelto fuera de SLA',
      resolvedOnTime: aTiempo,
    }
  }

  // El vencimiento se compara con el instante, no con el tiempo hábil restante: un ticket vencido el
  // viernes sigue vencido el sábado, aunque el sábado no corra el reloj.
  const vencido = ahora > vence
  const restanteMin = vencido
    ? -minutosHabilesEntre(vence, ahora, feriados)
    : minutosHabilesEntre(ahora, vence, feriados)

  const status: SlaStatus = vencido ? 'breached' : restanteMin / totalMin < 0.25 ? 'warning' : 'ok'

  const absMin = Math.abs(restanteMin)
  const h = Math.floor(absMin / 60)
  const m = absMin % 60

  const label = vencido
    ? h > 0 ? `Vencido hace ${h}h` : `Vencido hace ${m}m`
    : h > 0 ? `${h}h restantes`    : `${m}m restantes`

  return { status, remainingMs: restanteMin * 60_000, label }
}

export function slaComplianceStats(
  tickets: Ticket[],
  feriados: ReadonlySet<string>,
  ahora: number = Date.now(),
) {
  // El SLA se calcula UNA vez por ticket. Antes se llamaba a `getSlaInfo` cinco veces por ticket,
  // una por cada filtro; con el reloj laboral cada llamada recorre días, así que ese desperdicio
  // pasó de gratis a caro.
  const conInfo = tickets.map(t => ({ t, info: getSlaInfo(t, feriados, ahora) }))

  const activos = conInfo.filter(({ t }) => t.status !== 'resuelto' && t.status !== 'cancelado')

  // Solo los resueltos CON fecha entran en las métricas de tiempo: un
  // 'resuelto' sin `resolved_at` (dato heredado o editado a mano en la BD)
  // producía NaN en el promedio.
  const resueltos        = conInfo.filter(({ t }) => t.status === 'resuelto')
  const conFecha         = resueltos.filter(({ t }) => !!t.resolved_at)
  const resueltosSinFecha = resueltos.length - conFecha.length

  const breached = activos.filter(({ info }) => info.status === 'breached').length
  const warning  = activos.filter(({ info }) => info.status === 'warning').length
  const ok       = activos.filter(({ info }) => info.status === 'ok').length

  const resolvedOnTime  = conFecha.filter(({ info }) => info.resolvedOnTime === true).length
  const resolvedOffTime = conFecha.filter(({ info }) => info.resolvedOnTime === false).length

  const compliancePct = conFecha.length > 0
    ? Math.round((resolvedOnTime / conFecha.length) * 100)
    : null

  // El promedio también es de tiempo hábil: mezclarlo con horas de reloj haría que el panel
  // comparara dos unidades distintas en la misma fila. Un ticket que entró a las 4pm y se resolvió
  // a las 9 de la mañana siguiente tardó 1.5h de atención, no 17.
  const avgResolutionMin = conFecha.length > 0
    ? conFecha.reduce((suma, { t }) => suma + minutosHabilesEntre(
        Date.parse(t.created_at), Date.parse(t.resolved_at as string), feriados,
      ), 0) / conFecha.length
    : null

  const avgResolutionLabel = avgResolutionMin !== null
    ? avgResolutionMin > 60
      ? `${(avgResolutionMin / 60).toFixed(1)}h`
      : `${Math.round(avgResolutionMin)}m`
    : null

  return {
    breached, warning, ok,
    resolvedOnTime, resolvedOffTime,
    resueltosSinFecha,
    compliancePct, avgResolutionLabel,
  }
}
