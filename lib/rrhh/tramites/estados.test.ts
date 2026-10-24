import { describe, it, expect } from 'vitest'
import {
  esFinal, esPropio, MENSAJE_PROPIO, MENSAJE_SOLO_RRHH, MENSAJE_SUELDO, puedeCancelar, puedeResolver,
  puedeVerTramite, transicionValida, type ActorTramite, type TramiteParaDecidir,
} from './estados'
import { ESTADOS_TRAMITE } from './tipos'

const ANA = '11111111-1111-4111-8111-111111111111'
const RRHH = '22222222-2222-4222-8222-222222222222'

const tramite = (extra: Partial<TramiteParaDecidir> = {}): TramiteParaDecidir => ({
  estado: 'pendiente', tipo: 'libre', employee_id: ANA, solicitante_email: 'ana@mpl.hn', ...extra,
})
const actor = (extra: Partial<ActorTramite> = {}): ActorTramite => ({
  email: 'rrhh@mpl.hn', employeeId: RRHH, role: 'analista_rrhh', canSeeCompensation: true, ...extra,
})
const ana = actor({ email: 'ana@mpl.hn', employeeId: ANA, role: 'colaborador' })

describe('las transiciones', () => {
  it('pendiente va a los tres finales y los finales no van a ningún lado', () => {
    for (const a of ['aprobada', 'rechazada', 'cancelada'] as const) expect(transicionValida('pendiente', a)).toBe(true)
    for (const de of ['aprobada', 'rechazada', 'cancelada'] as const) {
      expect(esFinal(de)).toBe(true)
      for (const a of ESTADOS_TRAMITE) expect(transicionValida(de, a), `${de}→${a}`).toBe(false)
    }
    expect(esFinal('pendiente')).toBe(false)
  })
})

describe('esPropio', () => {
  it('por la persona de la sesión o por el correo, sin importar mayúsculas', () => {
    expect(esPropio(tramite(), { email: 'otra@mpl.hn', employeeId: ANA })).toBe(true)
    expect(esPropio(tramite(), { email: ' ANA@mpl.hn ', employeeId: null })).toBe(true)
    expect(esPropio(tramite(), { email: 'rrhh@mpl.hn', employeeId: RRHH })).toBe(false)
  })

  it('un actor sin persona nunca coincide solo por id', () => {
    expect(esPropio(tramite(), { email: 'otra@mpl.hn', employeeId: null })).toBe(false)
  })
})

describe('puedeResolver', () => {
  it('RRHH aprueba y rechaza el de otra persona', () => {
    expect(puedeResolver(tramite(), 'aprobada', actor())).toEqual({ ok: true })
    expect(puedeResolver(tramite(), 'rechazada', actor({ role: 'admin_rrhh' }))).toEqual({ ok: true })
  })

  it('nadie resuelve el propio, ni la administración de RRHH', () => {
    const propio = tramite({ employee_id: RRHH, solicitante_email: 'rrhh@mpl.hn' })
    expect(puedeResolver(propio, 'aprobada', actor({ role: 'admin_rrhh' }))).toEqual({ ok: false, error: MENSAJE_PROPIO })
    expect(puedeResolver(propio, 'rechazada', actor())).toEqual({ ok: false, error: MENSAJE_PROPIO })
  })

  it.each(['jefatura', 'colaborador', 'auditor'] as const)('%s no resuelve', role => {
    expect(puedeResolver(tramite(), 'aprobada', actor({ role }))).toEqual({ ok: false, error: MENSAJE_SOLO_RRHH })
    expect(puedeResolver(tramite(), 'rechazada', actor({ role }))).toEqual({ ok: false, error: MENSAJE_SOLO_RRHH })
  })

  it('la constancia con sueldo la aprueba solo quien ve compensación; rechazarla no lo exige', () => {
    const conSueldo = tramite({ tipo: 'constancia_con_sueldo' })
    expect(puedeResolver(conSueldo, 'aprobada', actor({ canSeeCompensation: false }))).toEqual({ ok: false, error: MENSAJE_SUELDO })
    expect(puedeResolver(conSueldo, 'rechazada', actor({ canSeeCompensation: false }))).toEqual({ ok: true })
    expect(puedeResolver(tramite({ tipo: 'constancia_sin_sueldo' }), 'aprobada', actor({ canSeeCompensation: false }))).toEqual({ ok: true })
  })

  it('un final no se resuelve otra vez', () => {
    const r = puedeResolver(tramite({ estado: 'aprobada' }), 'rechazada', actor())
    expect(r).toEqual({ ok: false, error: 'Este trámite ya está aprobado: no cambia de estado.' })
  })
})

describe('puedeCancelar', () => {
  it('solo quien lo pidió, y solo pendiente', () => {
    expect(puedeCancelar(tramite(), ana)).toEqual({ ok: true })
    expect(puedeCancelar(tramite({ estado: 'rechazada' }), ana))
      .toEqual({ ok: false, error: 'Este trámite ya está rechazado: no cambia de estado.' })
  })

  it('RRHH no cancela el trámite de otra persona, ni alguien fuera del padrón', () => {
    expect(puedeCancelar(tramite(), actor({ role: 'admin_rrhh' })))
      .toEqual({ ok: false, error: 'Solo quien pidió el trámite puede cancelarlo.' })
    expect(puedeCancelar(tramite(), actor({ employeeId: null })).ok).toBe(false)
  })
})

describe('puedeVerTramite', () => {
  it('la persona ve el suyo y RRHH los de su ámbito; la jefatura y el auditor no', () => {
    expect(puedeVerTramite(tramite(), ana)).toBe(true)
    expect(puedeVerTramite(tramite(), actor())).toBe(true)
    expect(puedeVerTramite(tramite(), actor({ role: 'jefatura' }))).toBe(false)
    expect(puedeVerTramite(tramite(), actor({ role: 'auditor' }))).toBe(false)
    expect(puedeVerTramite(tramite(), actor({ role: 'colaborador', employeeId: RRHH }))).toBe(false)
  })
})
