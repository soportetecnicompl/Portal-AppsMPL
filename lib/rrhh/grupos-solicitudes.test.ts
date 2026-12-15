import { describe, it, expect } from 'vitest'
import {
  UMBRAL_ATRASO_DIAS, estaAtrasada, grupoDe, jefeDe, recordatorioMailto, type FilaGrupo,
} from './grupos-solicitudes'

const f = (o: Partial<FilaGrupo> = {}): FilaGrupo => ({ estado: 'pendiente', flujo: 2, created_at: '2026-12-10T12:00:00Z', ...o })

describe('grupoDe', () => {
  it('con la jefatura: la pendiente de dos etapas', () => {
    expect(grupoDe(f(), { esRrhh: true })).toBe('jefatura')
  })
  it('para RRHH: la pendiente de RRHH', () => {
    expect(grupoDe(f({ estado: 'pendiente_rrhh' }), { esRrhh: true })).toBe('rrhh')
    expect(grupoDe(f({ estado: 'pendiente_rrhh' }), { esRrhh: false })).toBe('rrhh')
  })
  it('la de una sola etapa va con quien la resuelve: RRHH la ve en «Para RRHH», una jefatura en «Con jefatura»', () => {
    expect(grupoDe(f({ flujo: 1 }), { esRrhh: true })).toBe('rrhh')
    expect(grupoDe(f({ flujo: 1 }), { esRrhh: false })).toBe('jefatura')
  })
  it('listas: aprobada, registrada y rechazada', () => {
    for (const estado of ['aprobada', 'registrada', 'rechazada'] as const) {
      expect(grupoDe(f({ estado }), { esRrhh: true })).toBe('listas')
    }
  })
  it('una aprobada que aún espera el sueldo sube a «Para RRHH»', () => {
    expect(grupoDe(f({ estado: 'aprobada' }), { esRrhh: true, esperaResolucion: true })).toBe('rrhh')
  })
  it('cancelada y borrador no van en ningún grupo', () => {
    expect(grupoDe(f({ estado: 'cancelada' }), { esRrhh: true })).toBeNull()
    expect(grupoDe(f({ estado: 'borrador' }), { esRrhh: true })).toBeNull()
  })
})

describe('estaAtrasada', () => {
  it('el umbral es de 3 días y se pasa al cuarto', () => {
    expect(UMBRAL_ATRASO_DIAS).toBe(3)
    expect(estaAtrasada(f({ created_at: '2026-12-12T12:00:00Z' }), '2026-12-15')).toBe(false) // 3 días
    expect(estaAtrasada(f({ created_at: '2026-12-11T12:00:00Z' }), '2026-12-15')).toBe(true)  // 4 días
  })
  it('solo cuenta con la jefatura: ni la de RRHH ni la de una etapa ni la lista', () => {
    const vieja = '2026-11-01T12:00:00Z'
    expect(estaAtrasada(f({ estado: 'pendiente_rrhh', created_at: vieja }), '2026-12-15')).toBe(false)
    expect(estaAtrasada(f({ flujo: 1, created_at: vieja }), '2026-12-15')).toBe(false)
    expect(estaAtrasada(f({ estado: 'aprobada', created_at: vieja }), '2026-12-15')).toBe(false)
  })
})

describe('jefeDe', () => {
  const p = (id: string, jefe: string | null, email = `${id}@mpl.hn`) =>
    ({ id, first_name: id.toUpperCase(), last_name: 'Pérez', email, jefe_id: jefe })
  it('encuentra al jefe de la persona', () => {
    expect(jefeDe('a', [p('a', 'j'), p('j', null)])).toEqual({ nombre: 'J Pérez', email: 'j@mpl.hn' })
  })
  it('sin jefe, o con el jefe fuera de la lista o sin correo, devuelve null (no inventa un destinatario)', () => {
    expect(jefeDe('a', [p('a', null)])).toBeNull()
    expect(jefeDe('a', [p('a', 'j')])).toBeNull()
    expect(jefeDe('a', [p('a', 'j'), p('j', null, '  ')])).toBeNull()
  })
})

describe('recordatorioMailto', () => {
  const url = recordatorioMailto({
    jefe: { nombre: 'Luis Mejía', email: 'luis@mpl.hn' }, colaborador: 'Ana Pérez',
    tipo: 'Vacaciones', rango: '20–24 dic', dias: 5,
  })
  it('va al correo del jefe con asunto y cuerpo codificados', () => {
    expect(url.startsWith('mailto:luis@mpl.hn?subject=')).toBe(true)
    const q = new URLSearchParams(url.split('?')[1])
    expect(q.get('subject')).toContain('Ana Pérez')
    expect(q.get('body')).toContain('Hola Luis')
    expect(q.get('body')).toContain('5 días')
  })
  it('no lleva motivo: no hay dónde ponerlo', () => {
    expect(decodeURIComponent(url)).not.toMatch(/motivo/i)
  })
})

describe('grupoDe: RRHH sin jefe vigente', () => {
  it('si RRHH puede aprobar la etapa del jefe, la solicitud es suya; una jefatura la sigue viendo con jefatura', () => {
    expect(grupoDe(f(), { esRrhh: true, aprobaComoJefe: true })).toBe('rrhh')
    expect(grupoDe(f(), { esRrhh: false, aprobaComoJefe: true })).toBe('jefatura')
    expect(grupoDe(f(), { esRrhh: true, aprobaComoJefe: false })).toBe('jefatura')
  })
})
