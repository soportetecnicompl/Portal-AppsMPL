import { describe, expect, it } from 'vitest'
import { DATOS_INVALIDOS, leerSolicitudGuiada } from './esquemas'

const VACACIONES = { tipo: 'vacaciones', desde: '2026-11-02', hasta: '2026-11-06', nota: 'Viaje' }
const HOME_OFFICE = { tipo: 'home_office', desde: '2026-11-02', hasta: '2026-11-03' }
const DILIGENCIA = { tipo: 'diligencia_personal', dia: 'hoy', horaDesde: '10:00', horaHasta: '12:00', motivo: 'Banco' }
const SALIDA = { tipo: 'salida_trabajo', dia: 'manana', horaDesde: '08:00', horaHasta: '11:00', destino: 'Cliente' }

describe('leerSolicitudGuiada', () => {
  it('acepta los cuatro casos y recorta el texto', () => {
    expect(leerSolicitudGuiada({ ...VACACIONES, nota: '  Viaje  ' }))
      .toEqual({ ok: true, datos: { ...VACACIONES, nota: 'Viaje' } })
    expect(leerSolicitudGuiada(HOME_OFFICE)).toEqual({ ok: true, datos: HOME_OFFICE })
    expect(leerSolicitudGuiada(DILIGENCIA)).toEqual({ ok: true, datos: DILIGENCIA })
    expect(leerSolicitudGuiada(SALIDA)).toEqual({ ok: true, datos: SALIDA })
  })

  it('rechaza sueldoPropuesto/sueldoConfirmado enviados por el solicitante', () => {
    for (const clave of ['sueldoPropuesto', 'sueldoConfirmado', 'sueldo_propuesto', 'sueldo_confirmado']) {
      for (const base of [VACACIONES, HOME_OFFICE, DILIGENCIA, SALIDA]) {
        expect(leerSolicitudGuiada({ ...base, [clave]: 'con_sueldo' }), `${base.tipo} con ${clave}`)
          .toEqual({ ok: false, error: DATOS_INVALIDOS })
      }
    }
  })

  it('una clave de más da el error genérico aunque otro campo tenga su propio mensaje', () => {
    expect(leerSolicitudGuiada({ ...DILIGENCIA, motivo: '', sueldoPropuesto: 'con_sueldo' }))
      .toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada({ ...SALIDA, destino: '', employeeId: 'x' }))
      .toEqual({ ok: false, error: DATOS_INVALIDOS })
  })

  it('rechaza las claves de otra persona, de estado o de flujo', () => {
    for (const clave of ['employeeId', 'employee_id', 'solicitanteEmail', 'estado', 'flujo', 'excepcionAnticipacion']) {
      expect(leerSolicitudGuiada({ ...HOME_OFFICE, [clave]: 'x' }), clave).toEqual({ ok: false, error: DATOS_INVALIDOS })
    }
  })

  it('rechaza un tipo permiso_con_sueldo y cualquier tipo que no es guiado', () => {
    for (const tipo of ['permiso_con_sueldo', 'permiso_sin_sueldo', 'incapacidad', '', undefined]) {
      expect(leerSolicitudGuiada({ ...HOME_OFFICE, tipo }), String(tipo)).toEqual({ ok: false, error: DATOS_INVALIDOS })
    }
    expect(leerSolicitudGuiada(null)).toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada('vacaciones')).toEqual({ ok: false, error: DATOS_INVALIDOS })
  })

  it('rechaza horas en vacaciones y fechas rango en diligencia', () => {
    expect(leerSolicitudGuiada({ ...VACACIONES, horaDesde: '08:00', horaHasta: '10:00' }))
      .toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada({ ...HOME_OFFICE, dia: 'hoy' })).toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada({ ...DILIGENCIA, desde: '2026-11-02', hasta: '2026-11-03' }))
      .toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada({ ...SALIDA, desde: '2026-11-02' })).toEqual({ ok: false, error: DATOS_INVALIDOS })
  })

  it('una diligencia no lleva destino y una salida no lleva motivo', () => {
    expect(leerSolicitudGuiada({ ...DILIGENCIA, destino: 'x' })).toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada({ ...SALIDA, motivo: 'x' })).toEqual({ ok: false, error: DATOS_INVALIDOS })
  })

  it('el día es hoy o mañana, nunca una fecha que mande el navegador', () => {
    expect(leerSolicitudGuiada({ ...DILIGENCIA, dia: '2026-10-22' })).toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada({ ...SALIDA, dia: 'pasado' })).toEqual({ ok: false, error: DATOS_INVALIDOS })
  })

  it('las fechas tienen que existir y el fin no va antes del inicio', () => {
    expect(leerSolicitudGuiada({ ...VACACIONES, desde: '2026-02-30', hasta: '2026-03-02' }))
      .toEqual({ ok: false, error: 'Elige una fecha de inicio válida.' })
    expect(leerSolicitudGuiada({ ...VACACIONES, hasta: '2026-13-01' }))
      .toEqual({ ok: false, error: 'Elige una fecha de fin válida.' })
    expect(leerSolicitudGuiada({ ...HOME_OFFICE, desde: '2026-11-05', hasta: '2026-11-04' }))
      .toEqual({ ok: false, error: 'La fecha de fin no puede ser anterior a la de inicio.' })
  })

  it('un rango de más de 366 días no entra', () => {
    expect(leerSolicitudGuiada({ ...HOME_OFFICE, desde: '2026-11-02', hasta: '2027-11-03' }))
      .toEqual({ ok: false, error: 'El rango no puede pasar de 366 días.' })
    expect(leerSolicitudGuiada({ ...HOME_OFFICE, desde: '2026-11-02', hasta: '2027-11-02' }).ok).toBe(true)
  })

  it('las horas van en formato de 24 horas', () => {
    for (const hora of ['8:00', '24:00', '10:60', '10:00:00', '10h']) {
      expect(leerSolicitudGuiada({ ...DILIGENCIA, horaDesde: hora }), hora)
        .toEqual({ ok: false, error: 'Escribe las horas en formato de 24 horas, por ejemplo 08:30.' })
    }
  })

  it('el motivo de la diligencia y el destino de la salida son obligatorios', () => {
    expect(leerSolicitudGuiada({ ...DILIGENCIA, motivo: '   ' }))
      .toEqual({ ok: false, error: 'Escribe el motivo de la diligencia.' })
    const { motivo: _m, ...sinMotivo } = DILIGENCIA
    expect(leerSolicitudGuiada(sinMotivo)).toEqual({ ok: false, error: DATOS_INVALIDOS })
    expect(leerSolicitudGuiada({ ...SALIDA, destino: '' }))
      .toEqual({ ok: false, error: 'Escribe a dónde vas o por qué.' })
  })

  it('el texto tiene tope', () => {
    expect(leerSolicitudGuiada({ ...VACACIONES, nota: 'a'.repeat(501) }))
      .toEqual({ ok: false, error: 'El texto no puede pasar de 500 caracteres.' })
    expect(leerSolicitudGuiada({ ...SALIDA, destino: 'a'.repeat(201) }))
      .toEqual({ ok: false, error: 'El destino no puede pasar de 200 caracteres.' })
    expect(leerSolicitudGuiada({ ...VACACIONES, nota: 'a'.repeat(500) }).ok).toBe(true)
  })

  it('un campo que no es texto da el error genérico', () => {
    expect(leerSolicitudGuiada({ ...VACACIONES, nota: 5 })).toEqual({ ok: false, error: DATOS_INVALIDOS })
  })
})
