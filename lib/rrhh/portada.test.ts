import { describe, it, expect } from 'vitest'
import { puedeVerAnalitica, type RrhhRole } from './permissions'
import { destinoDePortada, portadaDe, RUTA_ANALITICA, RUTA_CATALOGOS } from './portada'
import type { TipoAlcance } from './alcance'

const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('puedeVerAnalitica', () => {
  it('solo admin_rrhh y analista_rrhh', () => {
    expect(ROLES.filter(puedeVerAnalitica)).toEqual(['admin_rrhh', 'analista_rrhh'])
  })
  it('jefatura, colaborador y auditor no', () => {
    for (const r of ['jefatura', 'colaborador', 'auditor'] as const) expect(puedeVerAnalitica(r)).toBe(false)
  })
})

describe('destinoDePortada', () => {
  it('admin y analista aterrizan en la analítica', () => {
    expect(destinoDePortada('admin_rrhh', 'todos')).toBe('/portales/rrhh/analitica')
    expect(destinoDePortada('analista_rrhh', 'todos')).toBe('/portales/rrhh/analitica')
    expect(RUTA_ANALITICA).toBe('/portales/rrhh/analitica')
  })
  it('el auditor (alcance todos) aterriza donde aterrizaba: catálogos', () => {
    expect(destinoDePortada('auditor', 'todos')).toBe('/portales/rrhh/catalogos')
    expect(RUTA_CATALOGOS).toBe('/portales/rrhh/catalogos')
  })
  it('la jefatura aterriza en su equipo y el colaborador en su inicio', () => {
    expect(destinoDePortada('jefatura', 'equipo')).toBe('/portales/rrhh/colaboradores')
    expect(destinoDePortada('colaborador', 'propio')).toBe('/portales/rrhh/inicio')
  })
  it('el rol manda sobre el alcance: un admin siempre va a la analítica', () => {
    for (const a of ['todos', 'equipo', 'propio'] as TipoAlcance[]) {
      expect(destinoDePortada('admin_rrhh', a)).toBe('/portales/rrhh/analitica')
    }
  })
  it('sin bucles: el destino nunca es la raíz del portal', () => {
    for (const r of ROLES) for (const a of ['todos', 'equipo', 'propio'] as TipoAlcance[]) {
      expect(destinoDePortada(r, a)).not.toBe('/portales/rrhh')
    }
  })
})

describe('portadaDe', () => {
  it('es la misma regla que destinoDePortada, con el booleano ya resuelto', () => {
    for (const r of ROLES) for (const a of ['todos', 'equipo', 'propio'] as TipoAlcance[]) {
      expect(portadaDe(puedeVerAnalitica(r), a)).toBe(destinoDePortada(r, a))
    }
  })
  it('quien ve la analítica aterriza en ella; los demás, según su alcance', () => {
    expect(portadaDe(true, 'propio')).toBe(RUTA_ANALITICA)
    expect(portadaDe(false, 'todos')).toBe(RUTA_CATALOGOS)
    expect(portadaDe(false, 'equipo')).toBe('/portales/rrhh/colaboradores')
    expect(portadaDe(false, 'propio')).toBe('/portales/rrhh/inicio')
  })
})
