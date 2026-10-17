import { describe, expect, it } from 'vitest'
import { alcanceEquipo, alcanceTodos } from './alcance'
import { buildPerms, type RrhhRole } from './permissions'
import type { FilaTramite } from './tramites/tipos'
import { loMio, pendientesPorResolver } from './pendientes'

const ANA = '11111111-1111-4111-8111-111111111111' // jefatura
const BETO = '22222222-2222-4222-8222-222222222222'
const CARLA = '33333333-3333-4333-8333-333333333333'
const DIEGO = '55555555-5555-4555-8555-555555555555'
const EMPRESA = '44444444-4444-4444-8444-444444444444'

const nombres = new Map([
  [ANA, { nombre: 'Ana', empresaId: EMPRESA }],
  [CARLA, { nombre: 'Carla', empresaId: EMPRESA }],
])

const solicitud = (id: string, employee_id: string, extra: Record<string, unknown> = {}) => ({
  id, employee_id, tipo: 'vacaciones', estado: 'pendiente', desde: '2026-10-20', hasta: '2026-10-22',
  solicitante_email: employee_id === ANA ? 'ana@mpl.hn' : 'carla@mpl.hn',
  created_at: '2026-10-10T15:00:00Z', ...extra,
})
const incapacidad = (id: string, employee_id: string, estado = 'reportada', created_at = '2026-10-11T15:00:00Z') => ({
  id, employee_id, estado, desde: '2026-10-11', hasta: '2026-10-13', created_at,
})
const tramite = (id: string, employee_id: string, extra: Partial<FilaTramite> = {}): FilaTramite => ({
  id, empresa_id: EMPRESA, employee_id, tipo: 'libre', estado: 'pendiente', asunto: 'a', descripcion: 'd',
  datos: {}, solicitante_email: employee_id === ANA ? 'ana@mpl.hn' : 'carla@mpl.hn',
  resuelto_por_email: '', resolucion: '', resuelto_el: null, documento_id: null, ausencia_id: null, numero: null,
  created_at: '2026-10-12T15:00:00Z', updated_at: '2026-10-12T15:00:00Z', ...extra,
})

const actorDe = (role: RrhhRole, email: string, employeeId: string | null) => ({
  email, employeeId, perms: buildPerms(role),
})
const filas = {
  solicitudes: [solicitud('s-ana', ANA), solicitud('s-carla', CARLA)],
  incapacidades: [incapacidad('i-carla', CARLA)],
  tramites: [tramite('t-ana', ANA), tramite('t-carla', CARLA)],
}

describe('pendientesPorResolver', () => {
  it('la jefatura ve las solicitudes pendientes de su equipo, no la suya', () => {
    const r = pendientesPorResolver({
      actor: actorDe('jefatura', 'ana@mpl.hn', ANA),
      alcance: alcanceEquipo([ANA, CARLA]),
      nombres, ...filas,
    })
    expect(r.map(p => p.clave)).toEqual(['solicitud:s-carla'])
    expect(r[0]).toMatchObject({ clase: 'solicitud', etiqueta: 'Solicitud por resolver', persona: 'Carla', href: '/portales/rrhh/vacaciones' })
    expect(r[0].detalle).toBe('Vacaciones · 2026-10-20 al 2026-10-22')
  })

  it('quien no aprueba (analista) no ve solicitudes, sí incapacidades reportadas', () => {
    const r = pendientesPorResolver({
      actor: actorDe('analista_rrhh', 'rrhh@mpl.hn', null),
      alcance: alcanceTodos(),
      nombres, ...filas,
    })
    const claves = r.map(p => p.clave)
    expect(claves).not.toContain('solicitud:s-carla')
    expect(claves).toContain('incapacidad:i-carla')
    expect(r.find(p => p.clase === 'incapacidad')).toMatchObject({
      etiqueta: 'Incapacidad por confirmar', detalle: '2026-10-11 al 2026-10-13', href: '/portales/rrhh/incapacidades',
    })
  })

  it('el auditor no tiene nada por resolver', () => {
    const r = pendientesPorResolver({
      actor: actorDe('auditor', 'aud@mpl.hn', null),
      alcance: alcanceTodos(),
      nombres, ...filas,
    })
    expect(r).toEqual([])
  })

  it('un trámite propio no aparece por resolver', () => {
    const r = pendientesPorResolver({
      actor: actorDe('analista_rrhh', 'ana@mpl.hn', ANA),
      alcance: alcanceTodos(),
      nombres, solicitudes: [], incapacidades: [], tramites: filas.tramites,
    })
    expect(r.map(p => p.clave)).toEqual(['tramite:t-carla'])
    expect(r[0]).toMatchObject({ etiqueta: 'Solicitud a RRHH por resolver', href: '/portales/rrhh/tramites' })
    expect(r[0].detalle).toBe('Pedido el 2026-10-12')
  })

  it('fuera del padrón visible no cuenta', () => {
    const r = pendientesPorResolver({
      actor: actorDe('admin_rrhh', 'admin@mpl.hn', null),
      alcance: alcanceTodos(),
      nombres,
      solicitudes: [solicitud('s-beto', BETO, { solicitante_email: 'beto@mpl.hn' })],
      incapacidades: [incapacidad('i-beto', BETO)],
      tramites: [tramite('t-beto', BETO, { solicitante_email: 'beto@mpl.hn' })],
    })
    expect(r).toEqual([])
  })

  it('aprobadas, registradas y resueltas no cuentan', () => {
    const r = pendientesPorResolver({
      actor: actorDe('admin_rrhh', 'admin@mpl.hn', null),
      alcance: alcanceTodos(),
      nombres,
      solicitudes: [solicitud('s1', CARLA, { estado: 'aprobada' }), solicitud('s2', CARLA, { estado: 'rechazada' })],
      incapacidades: [incapacidad('i1', CARLA, 'registrada'), incapacidad('i2', CARLA, 'anulada')],
      tramites: [tramite('t1', CARLA, { estado: 'aprobada' }), tramite('t2', CARLA, { estado: 'cancelada' })],
    })
    expect(r).toEqual([])
  })

  it('lo más atrasado va arriba', () => {
    const r = pendientesPorResolver({
      actor: actorDe('admin_rrhh', 'admin@mpl.hn', null),
      alcance: alcanceTodos(),
      nombres,
      solicitudes: [solicitud('s-carla', CARLA)], // 10 oct
      incapacidades: [incapacidad('i-carla', CARLA, 'reportada', '2026-10-09T15:00:00Z')],
      tramites: [tramite('t-ana', ANA)], // 12 oct
    })
    expect(r.map(p => p.clave)).toEqual(['incapacidad:i-carla', 'solicitud:s-carla', 'tramite:t-ana'])
  })

  it('lo que está fuera del alcance de la jefatura no cuenta, aunque esté en el padrón', () => {
    const conDiego = new Map(nombres).set(DIEGO, { nombre: 'Diego', empresaId: EMPRESA })
    const r = pendientesPorResolver({
      actor: actorDe('jefatura', 'ana@mpl.hn', ANA),
      alcance: alcanceEquipo([ANA, CARLA]),
      nombres: conDiego,
      solicitudes: [solicitud('s-diego', DIEGO, { solicitante_email: 'diego@mpl.hn' })],
      incapacidades: [incapacidad('i-diego', DIEGO)],
      tramites: [tramite('t-diego', DIEGO, { solicitante_email: 'diego@mpl.hn' })],
    })
    expect(r).toEqual([])
    // Y con alcance total, las mismas filas sí cuentan (el filtro era el alcance).
    const todos = pendientesPorResolver({
      actor: actorDe('admin_rrhh', 'admin@mpl.hn', null),
      alcance: alcanceTodos(),
      nombres: conDiego,
      solicitudes: [solicitud('s-diego', DIEGO, { solicitante_email: 'diego@mpl.hn' })],
      incapacidades: [incapacidad('i-diego', DIEGO)],
      tramites: [tramite('t-diego', DIEGO, { solicitante_email: 'diego@mpl.hn' })],
    })
    expect(todos).toHaveLength(3)
  })

  it('analista sin acceso a compensación sí cuenta una constancia con sueldo (puede rechazarla)', () => {
    const base = actorDe('analista_rrhh', 'rrhh@mpl.hn', null)
    const analista = { ...base, perms: { ...base.perms, canSeeCompensation: false } }
    const r = pendientesPorResolver({
      actor: analista,
      alcance: alcanceTodos(),
      nombres, solicitudes: [], incapacidades: [],
      tramites: [tramite('t-sueldo', CARLA, { tipo: 'constancia_con_sueldo' })],
    })
    expect(r.map(p => p.clave)).toEqual(['tramite:t-sueldo'])
  })
})

describe('loMio', () => {
  it('lo mío dice el estado y nunca el motivo', () => {
    const r = loMio({
      solicitudes: [
        solicitud('s1', ANA, { motivo: 'SECRETO', estado: 'pendiente' }),
        solicitud('s2', ANA, { motivo: 'SECRETO', estado: 'aprobada', created_at: '2026-10-09T15:00:00Z' }),
        solicitud('s3', ANA, { motivo: 'SECRETO', estado: 'rechazada', created_at: '2026-10-08T15:00:00Z' }),
      ],
      incapacidades: [],
      tramites: [tramite('t1', ANA, { asunto: 'SECRETO', resolucion: 'SECRETO' })],
    }, 10)
    expect(JSON.stringify(r)).not.toContain('SECRETO')
    expect(r.filter(i => i.clave.startsWith('solicitud')).map(i => i.estado)).toEqual(['Pendiente', 'Aprobada', 'Rechazada'])
    expect(r.find(i => i.clave === 'tramite:t1')?.estado).toBe('Pendiente')
  })

  it('respeta el tope por clase, lo más nuevo primero', () => {
    const r = loMio({
      solicitudes: [
        solicitud('viejo', ANA, { created_at: '2026-10-01T15:00:00Z' }),
        solicitud('nuevo', ANA, { created_at: '2026-10-05T15:00:00Z' }),
      ],
      incapacidades: [], tramites: [],
    }, 1)
    expect(r.map(i => i.clave)).toEqual(['solicitud:nuevo'])
  })

  it('incapacidades: el estado tal cual, sin diagnóstico ni motivo', () => {
    const fila = { ...incapacidad('i1', ANA, 'registrada'), diagnostico: 'SECRETO', motivo: 'SECRETO' }
    const r = loMio({ solicitudes: [], tramites: [], incapacidades: [fila] }, 10)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ clave: 'incapacidad:i1', estado: 'registrada', detalle: '2026-10-11 al 2026-10-13' })
    expect(JSON.stringify(r)).not.toContain('SECRETO')
  })

  it('el orden global es descendente entre clases', () => {
    const r = loMio({
      solicitudes: [solicitud('s', ANA, { created_at: '2026-10-10T15:00:00Z' })],
      incapacidades: [incapacidad('i', ANA, 'reportada', '2026-10-13T15:00:00Z')],
      tramites: [tramite('t', ANA, { created_at: '2026-10-12T15:00:00Z' })],
    }, 10)
    expect(r.map(i => i.clave)).toEqual(['incapacidad:i', 'tramite:t', 'solicitud:s'])
  })

  it('un tipo o estado desconocido no lanza', () => {
    const r = loMio({
      solicitudes: [solicitud('s', ANA, { estado: 'raro' })],
      incapacidades: [],
      tramites: [tramite('t', ANA, { tipo: 'nuevo' as never, estado: 'otro' as never })],
    }, 10)
    expect(r.find(i => i.clave === 'tramite:t')).toMatchObject({ etiqueta: 'nuevo', estado: 'otro' })
    expect(r.find(i => i.clave === 'solicitud:s')?.estado).toBe('raro')
  })
})
