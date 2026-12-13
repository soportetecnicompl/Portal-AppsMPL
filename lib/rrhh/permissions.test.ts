import { describe, it, expect } from 'vitest'
import { buildPerms, componerPerms, esRrhhRole, rolDeClave, ROL_MINIMO, puedeAdministrarEvaluaciones, type RrhhRole } from './permissions'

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
    expect(c.canEdit).toBe(false)
    expect(c.canApprove).toBe(false)
  })

  /**
   * Desde el Incremento 2 el colaborador solicita sus vacaciones. canCreate NO le abre nada más:
   * todas las escrituras de catálogos, expediente, documentos y detalle exigen canEdit.
   */
  it('el colaborador crea solicitudes pero no edita ni aprueba', () => {
    const c = buildPerms('colaborador')
    expect(c.canCreate).toBe(true)
    expect(c.canEdit).toBe(false)
    expect(c.canDelete).toBe(false)
    expect(c.canApprove).toBe(false)
    expect(c.canPayroll).toBe(false)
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
      colaborador:   [true,  false, false, false, false, false, true ],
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

  /**
   * Una clave inventada cae en el rol mínimo, y ahí no puede obtener NINGÚN permiso peligroso.
   *
   * `canCreate` queda deliberadamente fuera de esta lista desde el Incremento 2: crear una
   * solicitud para uno mismo —que es lo único que habilita, por el alcance 'propio'— es la
   * escritura menos peligrosa del módulo, y sigue necesitando que alguien con canApprove la
   * apruebe. Lo que no puede hacer un rol desconocido es editar, borrar, aprobar ni correr
   * planilla.
   */
  it('un rol inventado desde /portales/admin/roles no obtiene ningún permiso peligroso', () => {
    const p = buildPerms(rolDeClave('super_rrhh_2026'))
    expect(p.canEdit || p.canDelete || p.canApprove || p.canPayroll).toBe(false)
  })

  /**
   * Antes este test contaba cuántas banderas tenía en `true` cada rol y exigía que el mínimo
   * fuera el más bajo. Esa medida NUNCA fue válida y el Incremento 2 lo dejó a la vista: `auditor`
   * tiene una sola bandera pero ve la compensación de TODA la empresa, mientras `colaborador`
   * tiene dos y solo se ve a sí mismo. Contar banderas ignora el alcance, que es justamente lo
   * que decide cuánto puede ver alguien.
   *
   * Lo que sí significa algo es esto: el rol mínimo no puede escribir sobre el expediente de
   * nadie, ni aprobar, ni correr planilla.
   */
  it('el rol mínimo no puede editar, borrar, aprobar ni correr planilla', () => {
    const p = buildPerms(ROL_MINIMO)
    expect(p.canEdit).toBe(false)
    expect(p.canDelete).toBe(false)
    expect(p.canApprove).toBe(false)
    expect(p.canPayroll).toBe(false)
  })

  it('esRrhhRole no acepta claves ajenas', () => {
    expect(esRrhhRole('jefatura')).toBe(true)
    expect(esRrhhRole('tecnico')).toBe(false)
  })
})

describe('componerPerms', () => {
  const fila = { can_create: false, can_edit: false, can_delete: false, can_ticket: false }

  it('la fila de portal_roles manda y los opcionales caen al código', () => {
    // Sin los opcionales: caen a lo que dice el código para el rol.
    expect(componerPerms('jefatura', { ...fila, can_approve: undefined }).canApprove).toBe(true)
    expect(componerPerms('jefatura', { ...fila, can_approve: null }).canApprove).toBe(true)
    // Con el valor explícito: manda la fila, aunque diga que no.
    expect(componerPerms('jefatura', { ...fila, can_approve: false }).canApprove).toBe(false)
    // Los cuatro booleanos obligatorios salen de la fila, no del código.
    const p = componerPerms('admin_rrhh', fila)
    expect([p.canCreate, p.canEdit, p.canDelete, p.canTicket]).toEqual([false, false, false, false])
    expect(p.role).toBe('admin_rrhh')
    expect(p.canPayroll).toBe(true)
    expect(p.canSeeCompensation).toBe(true)
  })

  it('un can_payroll en falso de la fila gana sobre el código', () => {
    expect(componerPerms('admin_rrhh', { ...fila, can_payroll: false }).canPayroll).toBe(false)
  })

  it('sin fila, los permisos de código', () => {
    expect(componerPerms('analista_rrhh', null)).toEqual(buildPerms('analista_rrhh'))
  })
})

describe('quién administra las evaluaciones 360', () => {
  it('solo admin_rrhh puede', () => {
    expect(puedeAdministrarEvaluaciones('admin_rrhh')).toBe(true)
  })

  it.each(['analista_rrhh', 'jefatura', 'colaborador', 'auditor'] as const)('%s no puede', role => {
    expect(puedeAdministrarEvaluaciones(role)).toBe(false)
  })
})
