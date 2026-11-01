import { describe, it, expect } from 'vitest'
import {
  estaEnDestino, puedeResponder, rondaAbiertaHoy, rondaTerminada,
  type DestinoRonda, type PersonaParaDestino, type RondaConFechas,
} from './destino'

const ANA: PersonaParaDestino = { empresa_id: 'mpl', departamento_id: 'ops', sede: 'TGU', status: 'active' }
const TODA_MPL: DestinoRonda = { empresa_id: 'mpl', departamento_id: null, sede: null }
const abierta = (abre: string | null, cierra: string | null): RondaConFechas => ({ estado: 'abierta', abre, cierra })

describe('estaEnDestino', () => {
  it('sin departamento ni sede, el destino es toda la empresa', () => {
    expect(estaEnDestino(ANA, TODA_MPL)).toBe(true)
  })
  it('otra empresa del grupo no entra', () => {
    expect(estaEnDestino(ANA, { ...TODA_MPL, empresa_id: 'aisa' })).toBe(false)
  })
  it('con departamento, solo ese departamento', () => {
    expect(estaEnDestino(ANA, { ...TODA_MPL, departamento_id: 'ops' })).toBe(true)
    expect(estaEnDestino(ANA, { ...TODA_MPL, departamento_id: 'ventas' })).toBe(false)
    expect(estaEnDestino({ ...ANA, departamento_id: null }, { ...TODA_MPL, departamento_id: 'ops' })).toBe(false)
  })
  it('con sede, solo esa sede', () => {
    expect(estaEnDestino(ANA, { ...TODA_MPL, sede: 'TGU' })).toBe(true)
    expect(estaEnDestino(ANA, { ...TODA_MPL, sede: 'SPS' })).toBe(false)
  })
  it('una persona inactiva no está en ningún destino', () => {
    expect(estaEnDestino({ ...ANA, status: 'inactive' }, TODA_MPL)).toBe(false)
  })
})

describe('rondaAbiertaHoy', () => {
  it('un borrador o una cerrada no se responden', () => {
    expect(rondaAbiertaHoy({ estado: 'borrador', abre: '2026-10-01', cierra: '2026-10-31' }, '2026-10-15')).toBe(false)
    expect(rondaAbiertaHoy({ estado: 'cerrada', abre: '2026-10-01', cierra: '2026-10-31' }, '2026-10-15')).toBe(false)
  })
  it('antes de abrir no; el día que abre sí', () => {
    expect(rondaAbiertaHoy(abierta('2026-10-10', '2026-10-31'), '2026-10-09')).toBe(false)
    expect(rondaAbiertaHoy(abierta('2026-10-10', '2026-10-31'), '2026-10-10')).toBe(true)
  })
  it('el día de cierre todavía se responde; el siguiente ya no', () => {
    // `hoy` es el día de Honduras (fechaEnHonduras): a las 7 p. m. del 31 sigue siendo el 31.
    expect(rondaAbiertaHoy(abierta('2026-10-01', '2026-10-31'), '2026-10-31')).toBe(true)
    expect(rondaAbiertaHoy(abierta('2026-10-01', '2026-10-31'), '2026-11-01')).toBe(false)
  })
  it('sin fechas no se responde', () => {
    expect(rondaAbiertaHoy(abierta(null, null), '2026-10-15')).toBe(false)
  })
  it('una ronda ya mezclada no se responde, aunque siga abierta y en fechas (igual que rrhh_pulse_responder)', () => {
    const mezclada = { ...abierta('2026-10-01', '2026-10-31'), mezclada_el: '2026-10-20T12:00:00Z' }
    expect(rondaAbiertaHoy(mezclada, '2026-10-15')).toBe(false)
  })
  it('mezclada_el nulo o ausente no la bloquea', () => {
    expect(rondaAbiertaHoy({ ...abierta('2026-10-01', '2026-10-31'), mezclada_el: null }, '2026-10-15')).toBe(true)
    expect(rondaAbiertaHoy(abierta('2026-10-01', '2026-10-31'), '2026-10-15')).toBe(true)
  })
})

describe('rondaTerminada', () => {
  it('una cerrada terminó', () => {
    expect(rondaTerminada({ estado: 'cerrada', abre: '2026-10-01', cierra: '2026-10-31' }, '2026-10-15')).toBe(true)
  })
  it('una abierta terminó cuando pasó su fecha de cierre, no antes ni ese mismo día', () => {
    expect(rondaTerminada(abierta('2026-10-01', '2026-10-31'), '2026-10-31')).toBe(false)
    expect(rondaTerminada(abierta('2026-10-01', '2026-10-31'), '2026-11-01')).toBe(true)
  })
  it('un borrador no terminó', () => {
    expect(rondaTerminada({ estado: 'borrador', abre: null, cierra: null }, '2026-10-15')).toBe(false)
  })
  it('un borrador con fecha de cierre ya pasada tampoco terminó', () => {
    expect(rondaTerminada({ estado: 'borrador', abre: '2026-10-01', cierra: '2026-10-05' }, '2026-10-15')).toBe(false)
  })
  it('una abierta sin fecha de cierre no terminó', () => {
    expect(rondaTerminada(abierta(null, null), '2026-10-15')).toBe(false)
  })
})

describe('puedeResponder', () => {
  const ronda = { ...abierta('2026-10-01', '2026-10-31'), ...TODA_MPL }
  it('abierta, en el destino y sin responder: sí', () => {
    expect(puedeResponder({ ronda, persona: ANA, yaRespondio: false, hoy: '2026-10-15' })).toEqual({ ok: true })
  })
  it('primero la fecha, después el destino, después si ya respondió', () => {
    const fuera = { ...ANA, empresa_id: 'aisa' }
    expect(puedeResponder({ ronda, persona: fuera, yaRespondio: true, hoy: '2026-11-02' })).toMatchObject({ ok: false, motivo: 'no_abierta' })
    expect(puedeResponder({ ronda, persona: fuera, yaRespondio: true, hoy: '2026-10-15' })).toMatchObject({ ok: false, motivo: 'fuera_de_destino' })
    expect(puedeResponder({ ronda, persona: ANA, yaRespondio: true, hoy: '2026-10-15' })).toEqual({
      ok: false, motivo: 'ya_respondio', mensaje: 'Ya respondiste esta encuesta',
    })
  })
  it('una ronda ya mezclada no se responde: no_abierta', () => {
    const mezclada = { ...ronda, mezclada_el: '2026-10-20T12:00:00Z' }
    expect(puedeResponder({ ronda: mezclada, persona: ANA, yaRespondio: false, hoy: '2026-10-15' })).toMatchObject({ ok: false, motivo: 'no_abierta' })
  })
})
