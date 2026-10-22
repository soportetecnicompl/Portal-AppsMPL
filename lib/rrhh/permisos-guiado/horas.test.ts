import { describe, expect, it } from 'vitest'
import { hoyYMañana, maxHorasDeDiligencia, validarPorHoras } from './horas'

// Honduras es UTC-6 sin horario de verano: las 10:00 de Honduras son las 16:00 UTC.
const DIEZ_DE_LA_MANANA = new Date('2026-10-22T16:00:00Z') // 2026-10-22 10:00 en Honduras
const ONCE_Y_MEDIA_DE_LA_NOCHE = new Date('2026-10-23T05:30:00Z') // 2026-10-22 23:30 en Honduras

const base = {
  tipo: 'diligencia_personal' as const,
  dia: '2026-10-22',
  horaDesde: '11:00',
  horaHasta: '13:00',
  ahora: DIEZ_DE_LA_MANANA,
  maxHorasDiligencia: 4,
}

describe('validarPorHoras', () => {
  it('una diligencia válida devuelve los minutos', () => {
    expect(validarPorHoras(base)).toEqual({ ok: true, minutos: 120 })
  })

  it('fin igual al inicio falla', () => {
    expect(validarPorHoras({ ...base, horaDesde: '11:00', horaHasta: '11:00' })).toEqual({
      ok: false,
      error: 'La hora de fin debe ser posterior a la de inicio.',
    })
  })

  it('cruce de medianoche falla', () => {
    expect(
      validarPorHoras({ ...base, tipo: 'salida_trabajo', dia: '2026-10-23', horaDesde: '22:00', horaHasta: '02:00' }),
    ).toEqual({ ok: false, error: 'La hora de fin debe ser posterior a la de inicio.' })
  })

  it('4 h exactas pasan y 4 h 1 min fallan', () => {
    expect(validarPorHoras({ ...base, horaDesde: '11:00', horaHasta: '15:00' })).toEqual({ ok: true, minutos: 240 })
    expect(validarPorHoras({ ...base, horaDesde: '11:00', horaHasta: '15:01' })).toEqual({
      ok: false,
      error: 'Una diligencia personal puede durar como máximo 4 horas.',
    })
  })

  it('el máximo de horas viene del argumento, no de una constante', () => {
    expect(validarPorHoras({ ...base, horaDesde: '11:00', horaHasta: '17:00', maxHorasDiligencia: 6 })).toEqual({
      ok: true,
      minutos: 360,
    })
    expect(validarPorHoras({ ...base, horaDesde: '11:00', horaHasta: '13:01', maxHorasDiligencia: 2 })).toEqual({
      ok: false,
      error: 'Una diligencia personal puede durar como máximo 2 horas.',
    })
  })

  it('una salida por trabajo no tiene máximo de horas', () => {
    expect(
      validarPorHoras({ ...base, tipo: 'salida_trabajo', horaDesde: '11:00', horaHasta: '18:00' }),
    ).toEqual({ ok: true, minutos: 420 })
  })

  it('mañana a las 23:30 de Honduras es válido y pasado mañana no', () => {
    const tarde = { ...base, ahora: ONCE_Y_MEDIA_DE_LA_NOCHE, horaDesde: '08:00', horaHasta: '10:00' }
    expect(validarPorHoras({ ...tarde, dia: '2026-10-23' })).toEqual({ ok: true, minutos: 120 })
    expect(validarPorHoras({ ...tarde, dia: '2026-10-24' })).toEqual({
      ok: false,
      error: 'Solo puedes pedirlo para hoy o para mañana.',
    })
  })

  it('un día anterior a hoy o con otro formato falla', () => {
    const error = { ok: false, error: 'Solo puedes pedirlo para hoy o para mañana.' }
    expect(validarPorHoras({ ...base, dia: '2026-10-21' })).toEqual(error)
    expect(validarPorHoras({ ...base, dia: 'mañana' })).toEqual(error)
    expect(validarPorHoras({ ...base, dia: '' })).toEqual(error)
    expect(validarPorHoras({ ...base, dia: '2026-10-22T00:00' })).toEqual(error)
  })

  it('mañana el último día del mes y del año es el primero del siguiente', () => {
    // 31 de octubre 20:00 en Honduras = 1 de noviembre 02:00 UTC.
    const finDeMes = { ...base, ahora: new Date('2026-11-01T02:00:00Z'), horaDesde: '08:00', horaHasta: '09:00' }
    expect(validarPorHoras({ ...finDeMes, dia: '2026-11-01' })).toEqual({ ok: true, minutos: 60 })
    // 31 de diciembre 20:00 en Honduras = 1 de enero 02:00 UTC.
    const finDeAno = { ...base, ahora: new Date('2027-01-01T02:00:00Z'), horaDesde: '08:00', horaHasta: '09:00' }
    expect(validarPorHoras({ ...finDeAno, dia: '2027-01-01' })).toEqual({ ok: true, minutos: 60 })
    expect(validarPorHoras({ ...finDeAno, dia: '2027-01-02' }).ok).toBe(false)
  })

  it('una diligencia con inicio pasado falla pero una salida por trabajo con inicio pasado pasa', () => {
    const pasado = { ...base, horaDesde: '09:00', horaHasta: '11:00' }
    expect(validarPorHoras(pasado)).toEqual({
      ok: false,
      error: 'La hora de inicio de una diligencia no puede haber pasado ya.',
    })
    expect(validarPorHoras({ ...pasado, tipo: 'salida_trabajo' })).toEqual({ ok: true, minutos: 120 })
  })

  it('una diligencia que empieza justo en el minuto actual pasa', () => {
    // 10:00:45 en Honduras: el minuto actual es 10:00, que todavía no pasó.
    const ahora = new Date('2026-10-22T16:00:45Z')
    expect(validarPorHoras({ ...base, ahora, horaDesde: '10:00', horaHasta: '11:00' })).toEqual({ ok: true, minutos: 60 })
    expect(validarPorHoras({ ...base, ahora, horaDesde: '09:59', horaHasta: '11:00' }).ok).toBe(false)
  })

  it('pasada la medianoche de Honduras la hora actual es 00:xx, no 24:xx', () => {
    // 00:10 en Honduras = 06:10 UTC.
    const ahora = new Date('2026-10-22T06:10:00Z')
    expect(validarPorHoras({ ...base, ahora, horaDesde: '00:30', horaHasta: '01:00' })).toEqual({ ok: true, minutos: 30 })
  })

  it('el inicio pasado solo cuenta para hoy: mañana a una hora menor que la actual pasa', () => {
    expect(validarPorHoras({ ...base, dia: '2026-10-23', horaDesde: '08:00', horaHasta: '09:00' })).toEqual({
      ok: true,
      minutos: 60,
    })
  })

  it('formato de hora inválido falla', () => {
    const error = { ok: false, error: 'Escribe las horas en formato de 24 horas, por ejemplo 08:30.' }
    expect(validarPorHoras({ ...base, horaHasta: '24:00' })).toEqual(error)
    expect(validarPorHoras({ ...base, horaDesde: '7:5' })).toEqual(error)
    expect(validarPorHoras({ ...base, horaHasta: '9:30', horaDesde: '08:00', dia: '2026-10-23' })).toEqual(error)
    expect(validarPorHoras({ ...base, horaDesde: '' })).toEqual(error)
    expect(validarPorHoras({ ...base, horaHasta: '' })).toEqual(error)
    expect(validarPorHoras({ ...base, horaDesde: '11:60' })).toEqual(error)
    expect(validarPorHoras({ ...base, horaDesde: '11:00:00', horaHasta: '13:00:00' })).toEqual(error)
  })
})

describe('hoyYMañana', () => {
  it('a las 23:30 hora de Honduras (05:30 UTC del día siguiente) "hoy" sigue siendo el día de Honduras', () => {
    expect(hoyYMañana(ONCE_Y_MEDIA_DE_LA_NOCHE)).toEqual({ hoy: '2026-10-22', manana: '2026-10-23' })
  })

  it('cruza fin de mes, de año y de febrero', () => {
    expect(hoyYMañana(new Date('2026-11-01T02:00:00Z'))).toEqual({ hoy: '2026-10-31', manana: '2026-11-01' })
    expect(hoyYMañana(new Date('2027-01-01T02:00:00Z'))).toEqual({ hoy: '2026-12-31', manana: '2027-01-01' })
    expect(hoyYMañana(new Date('2027-02-28T16:00:00Z'))).toEqual({ hoy: '2027-02-28', manana: '2027-03-01' })
  })
})

describe('maxHorasDeDiligencia', () => {
  it('sin valor de política son 4', () => {
    expect(maxHorasDeDiligencia(undefined)).toBe(4)
  })

  it('un entero entre 1 y 12 se respeta', () => {
    expect(maxHorasDeDiligencia('1')).toBe(1)
    expect(maxHorasDeDiligencia('6')).toBe(6)
    expect(maxHorasDeDiligencia('12')).toBe(12)
  })

  it('valor de política inválido vuelve a 4', () => {
    for (const valor of ['', 'abc', '0', '13', '-2', '4.5', '2h', ' ']) {
      expect(maxHorasDeDiligencia(valor)).toBe(4)
    }
  })
})
