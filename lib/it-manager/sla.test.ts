import { describe, it, expect } from 'vitest'
import { getSlaInfo, slaComplianceStats, SLA_HOURS } from './sla'
import type { Ticket } from './types'

/**
 * El SLA con el reloj laboral.
 *
 * Las fechas van escritas en UTC con la hora de Honduras (UTC-6) en el comentario, y `ahora` se pasa
 * siempre explícito: con el plazo corriendo sólo en horario de oficina, un test relativo a
 * `Date.now()` diría una cosa un martes y otra un domingo.
 *
 * El calendario de referencia: viernes 21/08/2026, sábado 22, lunes 24, martes 25. Y el martes
 * 15/09, que es feriado.
 */

const T = (iso: string) => Date.parse(iso)

// Instantes de "ahora" que usan varios tests.
const VIERNES_9  = T('2026-08-21T15:00:00Z')
const VIERNES_17 = T('2026-08-21T23:00:00Z')
const SABADO_10  = T('2026-08-22T16:00:00Z')
const LUNES_830  = T('2026-08-24T14:30:00Z')

const SIN_FERIADOS: ReadonlySet<string> = new Set()
const FERIADOS = new Set(['2026-09-15'])

function ticket(p: Partial<Ticket>): Ticket {
  return {
    id: 'id', empresa_id: 'emp-1', number: 1, title: 't', description: '', type: 'soporte',
    status: 'abierto', priority: 'media', employee_id: null, asset_id: null,
    license_id: null, assigned_to: '', created_by: '', created_by_email: '',
    notes: '', resolved_at: null,
    created_at: '2026-08-21T15:00:00Z', // viernes 9:00
    updated_at: '2026-08-21T15:00:00Z',
    ...p,
  }
}

describe('getSlaInfo', () => {
  it('los plazos son horas laborales, no de reloj', () => {
    expect(SLA_HOURS).toEqual({ critica: 2, alta: 8, media: 24, baja: 72 })
  })

  it('un ticket crítico recién creado está en ok con todo su plazo', () => {
    const info = getSlaInfo(ticket({ priority: 'critica' }), SIN_FERIADOS, VIERNES_9)
    expect(info.status).toBe('ok')
    expect(info.remainingMs).toBe(SLA_HOURS.critica * 3_600_000)
  })

  /**
   * El caso del issue #13, de punta a punta: el crítico de viernes a las 5pm ya no figura vencido el
   * sábado por la mañana. Le quedan 30 minutos del viernes y 90 del lunes, así que el sábado tiene
   * hora y media de plazo — no un incumplimiento.
   */
  it('un crítico de viernes 5pm NO está vencido el sábado por la mañana', () => {
    const info = getSlaInfo(
      ticket({ priority: 'critica', created_at: '2026-08-21T23:00:00Z' }),
      SIN_FERIADOS,
      SABADO_10,
    )

    expect(info.status).toBe('ok')
    expect(info.label).toBe('1h restantes')
    expect(info.remainingMs).toBe(90 * 60_000)
  })

  it('el fin de semana no consume plazo', () => {
    const t = ticket({ priority: 'critica', created_at: '2026-08-21T23:00:00Z' })

    expect(getSlaInfo(t, SIN_FERIADOS, VIERNES_17).remainingMs).toBe(120 * 60_000)
    // El lunes a la apertura sólo se gastaron los 30 minutos que quedaban del viernes.
    expect(getSlaInfo(t, SIN_FERIADOS, LUNES_830).remainingMs).toBe(90 * 60_000)
  })

  it('marca breached cuando el plazo se agotó en horas hábiles', () => {
    // Crítica creada viernes 9:00 vence a las 11:00; a las 11:01 ya está vencida.
    const info = getSlaInfo(ticket({ priority: 'critica' }), SIN_FERIADOS, T('2026-08-21T17:01:00Z'))
    expect(info.status).toBe('breached')
    expect(info.label).toBe('Vencido hace 1m')
  })

  it('marca warning bajo el 25% del plazo restante', () => {
    // Media (24h laborales) creada viernes 8:30 vence el martes 14:30. El martes a las 13:00 quedan
    // 90 minutos: el 6% del plazo.
    const info = getSlaInfo(
      ticket({ priority: 'media', created_at: '2026-08-21T14:30:00Z' }),
      SIN_FERIADOS,
      T('2026-08-25T19:00:00Z'),
    )
    expect(info.status).toBe('warning')
    expect(info.label).toBe('1h restantes')
  })

  it('el feriado corre el vencimiento', () => {
    // Crítica creada el lunes 14/09 a las 16:00: 90 minutos ese día y los 30 restantes el miércoles,
    // porque el martes 15 es feriado. El miércoles a las 8:45 le quedan 15 minutos.
    const info = getSlaInfo(
      ticket({ priority: 'critica', created_at: '2026-09-14T22:00:00Z' }),
      FERIADOS,
      T('2026-09-16T14:45:00Z'),
    )
    expect(info.status).toBe('warning')
    expect(info.label).toBe('15m restantes')
  })

  it('sin los feriados cargados, ese mismo ticket figuraría vencido', () => {
    // Es lo que justifica el aviso del panel: el mismo ticket, con y sin el feriado, no dice lo
    // mismo. Sin el martes como feriado el plazo se agota el martes a las 9:00.
    const info = getSlaInfo(
      ticket({ priority: 'critica', created_at: '2026-09-14T22:00:00Z' }),
      SIN_FERIADOS,
      T('2026-09-16T14:45:00Z'),
    )
    expect(info.status).toBe('breached')
  })

  it('un resuelto dentro del plazo es ok y resolvedOnTime', () => {
    const info = getSlaInfo(
      ticket({ status: 'resuelto', priority: 'critica', resolved_at: '2026-08-21T16:00:00Z' }),
      SIN_FERIADOS, SABADO_10,
    )
    expect(info.resolvedOnTime).toBe(true)
    expect(info.status).toBe('ok')
  })

  it('un resuelto fuera del plazo es breached', () => {
    // Creada viernes 9:00 (vence 11:00), resuelta a las 15:00.
    const info = getSlaInfo(
      ticket({ status: 'resuelto', priority: 'critica', resolved_at: '2026-08-21T21:00:00Z' }),
      SIN_FERIADOS, SABADO_10,
    )
    expect(info.resolvedOnTime).toBe(false)
    expect(info.status).toBe('breached')
  })

  it('un ticket de viernes 5pm resuelto el lunes 9:30 cuenta como a tiempo', () => {
    // Con horas de reloj esto era un incumplimiento de tres días. Es el mismo caso del issue visto
    // desde el histórico: el % de cumplimiento sube porque antes castigaba el fin de semana.
    const info = getSlaInfo(
      ticket({
        status: 'resuelto', priority: 'critica',
        created_at: '2026-08-21T23:00:00Z',
        resolved_at: '2026-08-24T15:30:00Z',
      }),
      SIN_FERIADOS, T('2026-08-24T16:00:00Z'),
    )
    expect(info.resolvedOnTime).toBe(true)
  })
})

describe('slaComplianceStats', () => {
  it('no devuelve NaN cuando un resuelto no tiene resolved_at', () => {
    const stats = slaComplianceStats(
      [ticket({ id: 'a', status: 'resuelto', resolved_at: null })],
      SIN_FERIADOS, SABADO_10,
    )
    expect(stats.avgResolutionLabel).toBeNull()
    expect(stats.compliancePct).toBeNull()
    expect(stats.resueltosSinFecha).toBe(1)
  })

  it('el promedio se mide en tiempo hábil y sólo con los resueltos que tienen fecha', () => {
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', resolved_at: '2026-08-21T17:00:00Z' }), // 9:00 -> 11:00
      ticket({ id: 'b', status: 'resuelto', resolved_at: null }),
    ], SIN_FERIADOS, SABADO_10)

    expect(stats.avgResolutionLabel).toBe('2.0h')
    expect(stats.resueltosSinFecha).toBe(1)
  })

  it('el promedio no cuenta la noche: de 4:30pm a 9am son 1.5h de atención', () => {
    // Con horas de reloj este ticket promediaba 16.5h y el panel parecía un desastre.
    const stats = slaComplianceStats([
      ticket({
        id: 'a', status: 'resuelto',
        created_at: '2026-08-20T22:30:00Z',  // jueves 16:30
        resolved_at: '2026-08-21T15:00:00Z', // viernes 9:00
      }),
    ], SIN_FERIADOS, SABADO_10)

    expect(stats.avgResolutionLabel).toBe('1.5h')
  })

  it('cuenta activos por estado de SLA', () => {
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'abierto' }),
      ticket({ id: 'b', status: 'abierto', priority: 'critica', created_at: '2026-08-17T15:00:00Z' }),
      ticket({ id: 'c', status: 'cancelado' }),
    ], SIN_FERIADOS, VIERNES_9)

    expect(stats.ok).toBe(1)
    expect(stats.breached).toBe(1)
  })

  it('con lista vacía devuelve ceros y nulls, sin NaN', () => {
    const stats = slaComplianceStats([], SIN_FERIADOS, VIERNES_9)
    expect(stats.ok).toBe(0)
    expect(stats.compliancePct).toBeNull()
    expect(stats.avgResolutionLabel).toBeNull()
  })

  it('el cumplimiento es un porcentaje entero', () => {
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', priority: 'critica', resolved_at: '2026-08-21T16:00:00Z' }),
      ticket({ id: 'b', status: 'resuelto', priority: 'critica', resolved_at: '2026-08-21T21:00:00Z' }),
    ], SIN_FERIADOS, SABADO_10)

    expect(stats.compliancePct).toBe(50)
  })
})
