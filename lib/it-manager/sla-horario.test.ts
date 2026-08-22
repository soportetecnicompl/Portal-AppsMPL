import { describe, it, expect } from 'vitest'
import { APERTURA, CIERRE, inicioEfectivo, minutosHabilesEntre, sumarMinutosHabiles } from './sla-horario'

/**
 * El reloj del SLA en horario laboral.
 *
 * ── Cómo leer las fechas de estos tests ──
 * Los instantes se escriben en UTC y el comentario dice la hora de Honduras, que es UTC-6. La
 * conversión NO se hace con las funciones del módulo bajo prueba: un helper que sumara 6 horas
 * tendría el mismo error que el código y los dos se equivocarían de acuerdo. Por eso cada instante
 * va escrito a mano.
 *
 * Los tests no dependen de la zona horaria de la máquina: todo entra y sale como instante absoluto,
 * y el módulo resuelve la hora de pared con `Intl` y `timeZone` explícito.
 */

/** Feriados de prueba: el 15 de septiembre (martes en 2026) y la Semana Morazánica de ese año. */
const FERIADOS = new Set([
  '2026-09-15',
  '2026-10-07', '2026-10-08', '2026-10-09',
])

const SIN_FERIADOS: ReadonlySet<string> = new Set()

const T = (iso: string) => Date.parse(iso)

describe('la ventana laboral', () => {
  it('es de 8:30 a 17:30, o sea una jornada de nueve horas', () => {
    expect(APERTURA).toBe(8 * 60 + 30)
    expect(CIERRE).toBe(17 * 60 + 30)
    expect(CIERRE - APERTURA).toBe(540)
  })
})

describe('inicioEfectivo', () => {
  it('deja el instante como está si la oficina ya está abierta', () => {
    // Viernes 21/08/2026, 9:00 de Honduras.
    const dentro = T('2026-08-21T15:00:00Z')
    expect(inicioEfectivo(dentro, SIN_FERIADOS)).toBe(dentro)
  })

  it('antes de abrir espera a las 8:30 del mismo día', () => {
    // Viernes 6:00 de Honduras -> viernes 8:30.
    expect(inicioEfectivo(T('2026-08-21T12:00:00Z'), SIN_FERIADOS)).toBe(T('2026-08-21T14:30:00Z'))
  })

  it('después de cerrar salta al siguiente día hábil', () => {
    // Viernes 17:59 de Honduras -> lunes 8:30. El sábado y el domingo no existen para el reloj.
    expect(inicioEfectivo(T('2026-08-21T23:59:00Z'), SIN_FERIADOS)).toBe(T('2026-08-24T14:30:00Z'))
  })

  it('un ticket de sábado por la mañana arranca el lunes a las 8:30', () => {
    // Es el caso que el issue #13 pone como ejemplo.
    expect(inicioEfectivo(T('2026-08-22T16:00:00Z'), SIN_FERIADOS)).toBe(T('2026-08-24T14:30:00Z'))
  })

  it('se salta el feriado igual que el fin de semana', () => {
    // Lunes 14/09 18:00 de Honduras. El martes 15 es feriado, así que abre el miércoles 16.
    expect(inicioEfectivo(T('2026-09-15T00:00:00Z'), FERIADOS)).toBe(T('2026-09-16T14:30:00Z'))
  })

  it('las 8:30 en punto ya son horario de oficina', () => {
    const apertura = T('2026-08-21T14:30:00Z')
    expect(inicioEfectivo(apertura, SIN_FERIADOS)).toBe(apertura)
  })

  it('las 17:30 en punto ya no: el cierre no cuenta como abierto', () => {
    // Si contara, un ticket de las 17:30 tendría cero minutos de plazo ese día y el vencimiento
    // saldría igual — pero la etiqueta diría "abierto" en un momento en que no hay nadie.
    expect(inicioEfectivo(T('2026-08-21T23:30:00Z'), SIN_FERIADOS)).toBe(T('2026-08-24T14:30:00Z'))
  })
})

describe('sumarMinutosHabiles', () => {
  it('dentro de la jornada suma horas de reloj', () => {
    // Viernes 9:00 + 2h = viernes 11:00 de Honduras.
    expect(sumarMinutosHabiles(T('2026-08-21T15:00:00Z'), 120, SIN_FERIADOS))
      .toBe(T('2026-08-21T17:00:00Z'))
  })

  /**
   * El caso que motivó el issue #13: un crítico de viernes a las 5pm figuraba vencido el sábado por
   * la mañana. Ahora le quedan 30 minutos del viernes y los otros 90 arrancan el lunes.
   */
  it('un crítico de viernes 5pm vence el lunes por la mañana, no el sábado', () => {
    const vence = sumarMinutosHabiles(T('2026-08-21T23:00:00Z'), 120, SIN_FERIADOS)

    expect(vence).toBe(T('2026-08-24T16:00:00Z')) // lunes 10:00 de Honduras
    expect(new Date(vence).getUTCDay()).toBe(1)
  })

  it('las 24h de prioridad media son casi tres jornadas', () => {
    // Viernes 8:30 + 24h laborales: 9h el viernes, 9h el lunes, 6h el martes -> martes 14:30.
    expect(sumarMinutosHabiles(T('2026-08-21T14:30:00Z'), 24 * 60, SIN_FERIADOS))
      .toBe(T('2026-08-25T20:30:00Z'))
  })

  it('el plazo se detiene en el feriado y sigue al día siguiente', () => {
    // Lunes 14/09 16:00 + 2h: 90 minutos hasta el cierre, el martes 15 es feriado, los 30 que
    // faltan caen el miércoles 16 a las 9:00.
    expect(sumarMinutosHabiles(T('2026-09-14T22:00:00Z'), 120, FERIADOS))
      .toBe(T('2026-09-16T15:00:00Z'))
  })

  it('la Semana Morazánica corre el vencimiento una semana entera', () => {
    // Martes 06/10 16:00 + 2h, con el 7, 8 y 9 feriados: los 30 minutos que faltan caen el lunes 12.
    expect(sumarMinutosHabiles(T('2026-10-06T22:00:00Z'), 120, FERIADOS))
      .toBe(T('2026-10-12T15:00:00Z'))
  })

  it('un ticket de sábado cuenta desde el lunes', () => {
    // Sábado 10:00 + 2h -> lunes 10:30 de Honduras.
    expect(sumarMinutosHabiles(T('2026-08-22T16:00:00Z'), 120, SIN_FERIADOS))
      .toBe(T('2026-08-24T16:30:00Z'))
  })

  it('cero minutos devuelve la apertura, no el instante crudo', () => {
    expect(sumarMinutosHabiles(T('2026-08-22T16:00:00Z'), 0, SIN_FERIADOS))
      .toBe(T('2026-08-24T14:30:00Z'))
  })
})

describe('minutosHabilesEntre', () => {
  it('el fin de semana no cuenta', () => {
    // Viernes 17:00 -> lunes 9:00: 30 minutos del viernes y 30 del lunes.
    expect(minutosHabilesEntre(T('2026-08-21T23:00:00Z'), T('2026-08-24T15:00:00Z'), SIN_FERIADOS))
      .toBe(60)
  })

  it('un día hábil completo son 540 minutos', () => {
    expect(minutosHabilesEntre(T('2026-08-21T14:30:00Z'), T('2026-08-21T23:30:00Z'), SIN_FERIADOS))
      .toBe(540)
  })

  it('las horas de la noche no cuentan', () => {
    // Viernes 20:00 -> viernes 23:00 de Honduras: la oficina ya cerró.
    expect(minutosHabilesEntre(T('2026-08-22T02:00:00Z'), T('2026-08-22T05:00:00Z'), SIN_FERIADOS))
      .toBe(0)
  })

  it('el feriado tampoco cuenta', () => {
    // Lunes 14 17:00 -> miércoles 16 9:00, con el martes 15 feriado.
    expect(minutosHabilesEntre(T('2026-09-14T23:00:00Z'), T('2026-09-16T15:00:00Z'), FERIADOS))
      .toBe(60)
  })

  it('un rango invertido devuelve 0 y no un negativo', () => {
    // Un negativo se propagaría a la etiqueta como si al ticket le sobrara tiempo.
    expect(minutosHabilesEntre(T('2026-08-24T15:00:00Z'), T('2026-08-21T23:00:00Z'), SIN_FERIADOS))
      .toBe(0)
  })

  it('es la inversa de sumarMinutosHabiles', () => {
    // Lo que se suma es lo que se cuenta: si estas dos discreparan, la etiqueta de "restantes" y
    // la insignia de vencido dirían cosas distintas sobre el mismo ticket.
    const inicio = T('2026-08-21T15:00:00Z')
    for (const minutos of [30, 120, 8 * 60, 24 * 60, 72 * 60]) {
      const fin = sumarMinutosHabiles(inicio, minutos, FERIADOS)
      expect(minutosHabilesEntre(inicio, fin, FERIADOS), `${minutos} minutos`).toBe(minutos)
    }
  })
})
