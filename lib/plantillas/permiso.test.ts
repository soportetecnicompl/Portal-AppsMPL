import { describe, expect, it } from 'vitest'
import type { RrhhRole } from '@/lib/rrhh/permissions'
import { puedeGestionarPlantillas } from './permiso'

const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('puedeGestionarPlantillas', () => {
  it('admin_rrhh siempre puede, con o sin fila de gestor', () => {
    expect(puedeGestionarPlantillas('admin_rrhh', false)).toBe(true)
    expect(puedeGestionarPlantillas('admin_rrhh', true)).toBe(true)
  })

  it.each(ROLES.filter(r => r !== 'admin_rrhh'))('%s solo puede si está habilitado', rol => {
    expect(puedeGestionarPlantillas(rol, true)).toBe(true)
    expect(puedeGestionarPlantillas(rol, false)).toBe(false)
  })
})
