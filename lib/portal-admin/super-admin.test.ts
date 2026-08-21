import { describe, it, expect } from 'vitest'
import { quitariaElUltimoSuperAdmin, esUltimoSuperAdminActivo } from './super-admin'

const sa     = { id: 'sa',    is_super_admin: true,  active: true  }
const sa2    = { id: 'sa2',   is_super_admin: true,  active: true  }
const saOff  = { id: 'saOff', is_super_admin: true,  active: false }
const normal = { id: 'n',     is_super_admin: false, active: true  }

describe('quitariaElUltimoSuperAdmin', () => {
  it('bloquea quitar el flag al único super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { is_super_admin: false })).toBe(true)
  })

  it('bloquea desactivar al único super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { active: false })).toBe(true)
  })

  it('bloquea eliminar al único super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { eliminar: true })).toBe(true)
  })

  it('permite quitar el flag si queda otro super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, sa2], 'sa', { is_super_admin: false })).toBe(false)
  })

  it('no cuenta a un super admin inactivo como respaldo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, saOff], 'sa', { is_super_admin: false })).toBe(true)
  })

  it('permite cambios que no tocan el estado de super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', {})).toBe(false)
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { is_super_admin: true, active: true })).toBe(false)
  })

  it('no bloquea cambios sobre usuarios que no son super admin activos', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'n', { eliminar: true })).toBe(false)
    expect(quitariaElUltimoSuperAdmin([saOff, normal], 'saOff', { eliminar: true })).toBe(false)
  })

  it('no bloquea nada si el usuario no existe en la lista', () => {
    expect(quitariaElUltimoSuperAdmin([sa], 'fantasma', { eliminar: true })).toBe(false)
  })

  it('con cero super admins activos no bloquea ediciones ajenas', () => {
    expect(quitariaElUltimoSuperAdmin([saOff, normal], 'n', { active: false })).toBe(false)
  })
})

describe('esUltimoSuperAdminActivo', () => {
  it('es cierto para el único super admin activo', () => {
    expect(esUltimoSuperAdminActivo([sa, normal], 'sa')).toBe(true)
  })

  it('es falso cuando hay dos super admins activos', () => {
    expect(esUltimoSuperAdminActivo([sa, sa2], 'sa')).toBe(false)
  })

  it('es falso para quien no es super admin activo', () => {
    expect(esUltimoSuperAdminActivo([sa, saOff], 'saOff')).toBe(false)
  })
})
