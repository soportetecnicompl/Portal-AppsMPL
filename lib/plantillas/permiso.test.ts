import { describe, expect, it } from 'vitest'
import type { RrhhRole } from '@/lib/rrhh/permissions'
import { puedeGestionarPlantillas, ROLES_GESTORES_POSIBLES } from './permiso'

const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('puedeGestionarPlantillas', () => {
  it('admin_rrhh siempre puede, con o sin fila de gestor', () => {
    expect(puedeGestionarPlantillas('admin_rrhh', false)).toBe(true)
    expect(puedeGestionarPlantillas('admin_rrhh', true)).toBe(true)
  })

  it.each(ROLES_GESTORES_POSIBLES)('%s solo puede si está habilitado', rol => {
    expect(puedeGestionarPlantillas(rol, true)).toBe(true)
    expect(puedeGestionarPlantillas(rol, false)).toBe(false)
  })

  it.each(['colaborador', 'auditor'] as RrhhRole[])('%s no puede ni con una fila habilitada vieja', rol => {
    expect(puedeGestionarPlantillas(rol, true)).toBe(false)
    expect(puedeGestionarPlantillas(rol, false)).toBe(false)
  })

  it('los roles posibles son exactamente analista y jefatura', () => {
    expect([...ROLES_GESTORES_POSIBLES]).toEqual(['analista_rrhh', 'jefatura'])
    expect(ROLES.filter(r => r !== 'admin_rrhh' && !ROLES_GESTORES_POSIBLES.includes(r))).toEqual(['colaborador', 'auditor'])
  })
})
