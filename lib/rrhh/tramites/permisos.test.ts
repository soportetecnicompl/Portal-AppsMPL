import { describe, it, expect } from 'vitest'
import { buildPerms, puedePedirTramites, puedeResolverTramites, type RrhhRole } from '../permissions'

const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('quién resuelve trámites', () => {
  it('solo admin_rrhh y analista_rrhh', () => {
    expect(ROLES.filter(puedeResolverTramites)).toEqual(['admin_rrhh', 'analista_rrhh'])
  })

  it('NO es canApprove: la jefatura aprueba vacaciones y no trámites; el analista al revés', () => {
    expect(buildPerms('jefatura').canApprove).toBe(true)
    expect(puedeResolverTramites('jefatura')).toBe(false)
    expect(buildPerms('analista_rrhh').canApprove).toBe(false)
    expect(puedeResolverTramites('analista_rrhh')).toBe(true)
  })

  it('un rol desconocido no resuelve ni pide', () => {
    expect(puedeResolverTramites('otro' as RrhhRole)).toBe(false)
    expect(puedePedirTramites('otro' as RrhhRole)).toBe(false)
  })
})

describe('quién usa Mis trámites', () => {
  it('todos menos el auditor', () => {
    expect(ROLES.filter(puedePedirTramites)).toEqual(['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador'])
  })
})
