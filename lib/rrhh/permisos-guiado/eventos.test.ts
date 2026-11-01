import { describe, expect, it } from 'vitest'
import { eventosDe, idClienteDe } from './eventos'

/**
 * Qué se escribe en Google Calendar por cada solicitud (spec §8; Review Focus 4). Módulo puro.
 */

const base = {
  colaborador: 'Ana Pérez',
  desde: '2026-11-02',
  hasta: '2026-11-06',
  motivo: 'Viaje familiar a Copán',
}

const vacaciones = { ...base, tipo: 'vacaciones' as const, estado: 'aprobada' as const }
const homeOffice = { ...base, tipo: 'home_office' as const, estado: 'aprobada' as const }
const diligencia = {
  ...base, tipo: 'diligencia_personal' as const, estado: 'aprobada' as const,
  desde: '2026-10-21', hasta: '2026-10-21', horaDesde: '10:00:00', horaHasta: '12:30:00',
  motivo: 'Cita en el banco',
}
const salida = {
  ...base, tipo: 'salida_trabajo' as const, estado: 'registrada' as const,
  desde: '2026-10-21', hasta: '2026-10-21', horaDesde: '14:00', horaHasta: '16:00',
  motivo: 'Reunión privada con el cliente', destino: 'Oficina de Seguros Atlántida',
}

describe('eventosDe', () => {
  it('no hay eventos si la solicitud está pendiente o pendiente_rrhh', () => {
    for (const estado of ['pendiente', 'pendiente_rrhh', 'borrador', 'rechazada', 'cancelada'] as const) {
      expect(eventosDe({ ...vacaciones, estado }), estado).toBeNull()
      expect(eventosDe({ ...diligencia, estado }), estado).toBeNull()
    }
  })

  it('sin horas en diligencia o salida, o sin destino en la salida, no hay evento que armar', () => {
    for (const horas of [{ horaDesde: null }, { horaHasta: null }, { horaDesde: undefined }, { horaHasta: '  ' }]) {
      expect(eventosDe({ ...diligencia, ...horas }), JSON.stringify(horas)).toBeNull()
      expect(eventosDe({ ...salida, ...horas }), JSON.stringify(horas)).toBeNull()
    }
    for (const destino of [null, undefined, '', '   ']) {
      expect(eventosDe({ ...salida, destino }), String(destino)).toBeNull()
    }
    // Vacaciones y Home Office no llevan horas ni destino.
    expect(eventosDe({ ...vacaciones, destino: null })).not.toBeNull()
  })

  it('aprobada y registrada sí producen los dos eventos', () => {
    expect(eventosDe(vacaciones)).not.toBeNull()
    expect(eventosDe(salida)).not.toBeNull()
  })

  it('el personal lleva el motivo', () => {
    expect(eventosDe(vacaciones)!.personal).toEqual({
      titulo: 'Vacaciones',
      descripcion: 'Viaje familiar a Copán',
      privado: true,
      diaCompleto: { desde: '2026-11-02', hasta: '2026-11-06' },
    })
    expect(eventosDe(diligencia)!.personal.descripcion).toBe('Cita en el banco')
  })

  it('el personal sin motivo no lleva descripción', () => {
    for (const motivo of ['', '   ', null, undefined]) {
      expect(eventosDe({ ...homeOffice, motivo })!.personal).not.toHaveProperty('descripcion')
    }
  })

  it('el personal es privado (lleva el motivo); el compartido no lleva la marca', () => {
    for (const s of [vacaciones, homeOffice, diligencia, salida, { ...homeOffice, motivo: '' }]) {
      const r = eventosDe(s)!
      expect(r.personal.privado, s.tipo).toBe(true)
      expect(r.compartido, s.tipo).not.toHaveProperty('privado')
    }
  })

  it('el compartido nunca contiene el motivo', () => {
    for (const s of [vacaciones, homeOffice, diligencia, salida]) {
      const { compartido } = eventosDe(s)!
      expect(compartido).not.toHaveProperty('descripcion')
      expect(JSON.stringify(compartido)).not.toContain(s.motivo)
    }
  })

  it('los títulos de cada tipo', () => {
    expect(eventosDe(vacaciones)!.personal.titulo).toBe('Vacaciones')
    expect(eventosDe(homeOffice)!.personal.titulo).toBe('Home Office')
    expect(eventosDe(diligencia)!.personal.titulo).toBe('Diligencia personal')
    expect(eventosDe(salida)!.personal.titulo).toBe('Fuera: Oficina de Seguros Atlántida')

    expect(eventosDe(vacaciones)!.compartido.titulo).toBe('Ana Pérez, Vacaciones')
    expect(eventosDe(homeOffice)!.compartido.titulo).toBe('Ana Pérez, Home Office')
    expect(eventosDe(diligencia)!.compartido.titulo).toBe('Ana Pérez, Diligencia personal')
  })

  it('el compartido de salida por trabajo lleva el destino', () => {
    expect(eventosDe(salida)!.compartido).toEqual({
      titulo: 'Ana Pérez, Fuera: Oficina de Seguros Atlántida',
      conHora: { dia: '2026-10-21', horaDesde: '14:00', horaHasta: '16:00' },
    })
  })

  it('recorta los espacios del nombre y del destino', () => {
    const r = eventosDe({ ...salida, colaborador: '  Ana Pérez ', destino: '  Tegucigalpa ' })!
    expect(r.personal.titulo).toBe('Fuera: Tegucigalpa')
    expect(r.compartido.titulo).toBe('Ana Pérez, Fuera: Tegucigalpa')
  })

  it('vacaciones es día completo con fin inclusivo y diligencia es con hora', () => {
    const v = eventosDe(vacaciones)!
    // `hasta` inclusivo: el fin exclusivo de Google lo calcula lib/google/calendario.ts.
    expect(v.personal.diaCompleto).toEqual({ desde: '2026-11-02', hasta: '2026-11-06' })
    expect(v.compartido.diaCompleto).toEqual({ desde: '2026-11-02', hasta: '2026-11-06' })
    expect(v.personal).not.toHaveProperty('conHora')

    const h = eventosDe(homeOffice)!
    expect(h.compartido).toEqual({
      titulo: 'Ana Pérez, Home Office', diaCompleto: { desde: '2026-11-02', hasta: '2026-11-06' },
    })

    const d = eventosDe(diligencia)!
    expect(d.personal.conHora).toEqual({ dia: '2026-10-21', horaDesde: '10:00:00', horaHasta: '12:30:00' })
    expect(d.compartido.conHora).toEqual({ dia: '2026-10-21', horaDesde: '10:00:00', horaHasta: '12:30:00' })
    expect(d.personal).not.toHaveProperty('diaCompleto')
    expect(d.compartido).not.toHaveProperty('diaCompleto')
  })
})

describe('idClienteDe', () => {
  it('es el uuid de la fila sin guiones y en minúsculas (base32hex válido para Google)', () => {
    const id = idClienteDe('ABCDEF12-3456-4789-8ABC-DEF012345678')
    expect(id).toBe('abcdef1234564789' + '8abcdef012345678')
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/)
  })

  it('es determinista: la misma fila da siempre el mismo id', () => {
    const fila = '9b2f6c1e-0d4a-4c3b-8e7f-1a2b3c4d5e6f'
    expect(idClienteDe(fila)).toBe(idClienteDe(fila))
  })
})
