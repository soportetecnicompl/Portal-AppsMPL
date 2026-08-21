import { describe, it, expect } from 'vitest'
import { buildPerms, esRrhhRole, rolDeClave, ROL_MINIMO, type RrhhRole } from './permissions'

const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('buildPerms — la tabla del spec §6, hecha ejecutable', () => {
  it('solo admin_rrhh corre la planilla', () => {
    expect(buildPerms('admin_rrhh').canPayroll).toBe(true)
    for (const r of ROLES.filter(r => r !== 'admin_rrhh')) {
      expect(buildPerms(r).canPayroll, r).toBe(false)
    }
  })

  it('solo admin_rrhh elimina registros', () => {
    expect(buildPerms('admin_rrhh').canDelete).toBe(true)
    for (const r of ROLES.filter(r => r !== 'admin_rrhh')) {
      expect(buildPerms(r).canDelete, r).toBe(false)
    }
  })

  // Es la fila que justifica que can_approve y can_see_compensation sean permisos separados.
  it('la jefatura aprueba y registra solicitudes, sin ver compensación ni editar', () => {
    const j = buildPerms('jefatura')
    expect(j.canApprove).toBe(true)
    expect(j.canCreate).toBe(true)
    expect(j.canEdit).toBe(false)
    expect(j.canDelete).toBe(false)
    expect(j.canSeeCompensation).toBe(false)
  })

  // 'Ve la propia' no es un tercer valor del permiso: es este flag por el alcance 'propio'.
  it('el colaborador ve compensación, y su alcance la limita a la suya', () => {
    const c = buildPerms('colaborador')
    expect(c.canSeeCompensation).toBe(true)
    expect(c.canCreate).toBe(false)
    expect(c.canEdit).toBe(false)
    expect(c.canApprove).toBe(false)
  })

  it('el auditor ve todo y no escribe nada', () => {
    const a = buildPerms('auditor')
    expect(a.canSeeCompensation).toBe(true)
    expect(a.canCreate || a.canEdit || a.canDelete || a.canApprove || a.canPayroll).toBe(false)
  })

  it('el analista administra sin correr planilla ni aprobar', () => {
    const a = buildPerms('analista_rrhh')
    expect(a.canCreate).toBe(true)
    expect(a.canEdit).toBe(true)
    expect(a.canSeeCompensation).toBe(true)
    expect(a.canDelete).toBe(false)
    expect(a.canApprove).toBe(false)
    expect(a.canPayroll).toBe(false)
  })

  it('devuelve el rol dentro de los permisos, para que el banner no lo pierda', () => {
    for (const r of ROLES) expect(buildPerms(r).role).toBe(r)
  })

  /**
   * Esta tabla es el FALLBACK de cuando portal_roles no tiene la fila del rol, así que no puede
   * conceder MÁS que el seed de la migración: si lo hiciera, una fila faltante escalaría
   * privilegios en silencio en vez de degradarlos. La matriz de abajo es el espejo literal del
   * seed de 20260821000002_rrhh_roles.sql — si una cambia, el test lo señala.
   */
  it('no concede más que el seed de la migración', () => {
    const SEED: Record<RrhhRole, [boolean, boolean, boolean, boolean, boolean, boolean, boolean]> = {
      // create, edit, delete, ticket, approve, payroll, seeComp
      admin_rrhh:    [true,  true,  true,  true,  true,  true,  true ],
      analista_rrhh: [true,  true,  false, true,  false, false, true ],
      auditor:       [false, false, false, false, false, false, true ],
      jefatura:      [true,  false, false, false, true,  false, false],
      colaborador:   [false, false, false, false, false, false, true ],
    }
    for (const r of ROLES) {
      const p = buildPerms(r)
      const [create, edit, del, ticket, approve, payroll, seeComp] = SEED[r]
      expect([p.canCreate, p.canEdit, p.canDelete, p.canTicket,
              p.canApprove, p.canPayroll, p.canSeeCompensation], r)
        .toEqual([create, edit, del, ticket, approve, payroll, seeComp])
    }
  })
})

describe('rolDeClave — una clave desconocida baja al rol mínimo, no hereda permisos', () => {
  it('reconoce las cinco claves del catálogo', () => {
    for (const r of ROLES) expect(rolDeClave(r)).toBe(r)
  })

  it("'viewer' (el default de roles.at(-1) en el admin de usuarios) cae en colaborador", () => {
    expect(rolDeClave('viewer')).toBe('colaborador')
  })

  it("'admin' NO es admin_rrhh: una clave parecida no concede la planilla", () => {
    expect(rolDeClave('admin')).toBe('colaborador')
    expect(buildPerms(rolDeClave('admin')).canPayroll).toBe(false)
    expect(buildPerms(rolDeClave('admin')).canDelete).toBe(false)
  })

  it('null, undefined y cadena vacía caen en el rol mínimo', () => {
    expect(rolDeClave(null)).toBe(ROL_MINIMO)
    expect(rolDeClave(undefined)).toBe(ROL_MINIMO)
    expect(rolDeClave('   ')).toBe(ROL_MINIMO)
  })

  it('un rol inventado desde /portales/admin/roles no obtiene nada por descarte', () => {
    const p = buildPerms(rolDeClave('super_rrhh_2026'))
    expect(p.canCreate || p.canEdit || p.canDelete || p.canPayroll).toBe(false)
  })

  it('el rol mínimo es el de menos permisos de la tabla', () => {
    const cuenta = (r: RrhhRole) =>
      Object.values(buildPerms(r)).filter(v => v === true).length
    const minimo = Math.min(...ROLES.map(cuenta))
    expect(cuenta(ROL_MINIMO)).toBe(minimo)
  })

  it('esRrhhRole no acepta claves ajenas', () => {
    expect(esRrhhRole('jefatura')).toBe(true)
    expect(esRrhhRole('tecnico')).toBe(false)
  })
})
