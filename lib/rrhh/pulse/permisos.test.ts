import { describe, it, expect } from 'vitest'
import { puedeAdministrarPulse, puedeVerResultadosPulse, type RrhhRole } from '../permissions'

const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('quién administra el Pulse', () => {
  it('solo admin_rrhh y analista_rrhh: catálogo, rondas, resultados de la empresa y contactos', () => {
    expect(ROLES.filter(puedeAdministrarPulse)).toEqual(['admin_rrhh', 'analista_rrhh'])
  })
})

describe('quién ve resultados del Pulse', () => {
  it('RRHH y la jefatura (de su equipo); el colaborador y el auditor no', () => {
    expect(ROLES.filter(puedeVerResultadosPulse)).toEqual(['admin_rrhh', 'analista_rrhh', 'jefatura'])
    expect(puedeVerResultadosPulse('colaborador')).toBe(false)
    expect(puedeVerResultadosPulse('auditor')).toBe(false)
  })
})
