import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from '../tramites/doble-supabase'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  falloGuard: null as Error | null,
  rrhh: null as unknown,
  employeeId: null as string | null,
  correoConsultado: [] as string[],
  aristas: [] as { id: string; jefe_id: string | null }[],
  portalUser: null as unknown,
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => {
    if (m.falloGuard) throw m.falloGuard
    return m.rrhh
  },
  miColaboradorId: async (email: string) => {
    m.correoConsultado.push(email)
    return m.employeeId
  },
  getAristasMando: async () => m.aristas,
}))
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: async () => m.portalUser }))

const { CASO_NO_EXISTE, falloCasos, quienMira, requireCasos } = await import('./guard-casos')
const { filaMinima, getEntorno, getReceptoresPorEmpresa, leerCasos, registrarAcceso, relacionConCaso } = await import('./casos-server')
type Relacion = import('./visibilidad').Relacion
type ContextoCasos = import('./guard-casos').ContextoCasos

// ── El mundo de prueba ──────────────────────────────────────────────────────────
const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'
const E3 = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3' // fuera del ámbito de todos
const ANA = '11111111-1111-4111-8111-111111111111' // reportó C1 con nombre
const JEFE = '22222222-2222-4222-8222-222222222222' // jefatura de BETO
const BETO = '44444444-4444-4444-8444-444444444444' // involucrado en C1
const RITA = '55555555-5555-4555-8555-555555555555' // receptora de E1
const ROSA = '66666666-6666-4666-8666-666666666666' // receptora de E2
// Con letras: así un `toUpperCase()` en el test cambia de verdad el id.
const DANI = '8d8d8d8d-8d8d-4d8d-8d8d-8d8d8d8d8d8d' // designado de C1
const C1 = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a'
const C2 = '99999999-9999-4999-8999-999999999999'
const C_OTRA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

const AMBITO = ambitoVarias([E1, E2])

const caso = (id: string, empresa: string, dia: string, reportado: string | null = null, estado = 'nuevo') => ({
  id, empresa_id: empresa, tipo: 'queja', estado, creado_dia: dia, reportado_por_employee_id: reportado,
})
const ficha = (id: string, email: string, empresa: string, status = 'active') => ({ id, email, empresa_id: empresa, status })
const usuario = (email: string, active = true, superAdmin = false) => ({
  id: `u-${email}`, email, active, is_super_admin: superAdmin,
})
const accesoRrhh = (email: string, role = 'analista_rrhh', portal = 'rrhh') => ({ user_id: `u-${email}`, portal_id: portal, role })
const lee = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })

function ctxDe(email: string, employeeId: string | null, adminRrhhExplicito = false): ContextoCasos {
  return { email, employeeId, ambito: AMBITO, empresas: [E1, E2], adminRrhhExplicito }
}

beforeEach(() => {
  doble.reiniciar()
  m.falloGuard = null
  m.employeeId = ANA
  m.correoConsultado = []
  m.portalUser = { email: 'ana@mpl.hn', active: true, is_super_admin: false, access: [] }
  m.rrhh = {
    email: 'Ana@MPL.hn', perms: {}, alcance: { tipo: 'propio' }, ambito: ambitoUna(E1),
    empresas: [{ id: E1, nombre: 'MPL' }, { id: E2, nombre: 'AISA' }], puedeVerConsolidado: false,
  }
  m.aristas = [
    { id: ANA, jefe_id: null }, { id: JEFE, jefe_id: null }, { id: BETO, jefe_id: JEFE },
    { id: RITA, jefe_id: null }, { id: ROSA, jefe_id: null }, { id: DANI, jefe_id: null },
  ]
  lee('rrhh_casos', [caso(C1, E1, '2026-10-20', ANA), caso(C2, E2, '2026-10-21')])
  lee('rrhh_caso_involucrados', [
    { caso_id: C1, employee_id: BETO },
    { caso_id: C1, employee_id: null },
    { caso_id: C_OTRA, employee_id: ROSA },
  ])
  lee('rrhh_caso_designados', [
    { caso_id: C1, employee_id: DANI, quitado_dia: null },
    { caso_id: C1, employee_id: RITA, quitado_dia: '2026-10-20' },
    { caso_id: C_OTRA, employee_id: ROSA, quitado_dia: null },
  ])
  lee('rrhh_caso_accesos', [
    { caso_id: C2, actor_email: 'Rosa@MPL.hn', accion: 'excusarse' },
    { caso_id: C2, actor_email: 'otra@mpl.hn', accion: 'abrir' },
    { caso_id: C_OTRA, actor_email: 'dani@mpl.hn', accion: 'excusarse' },
  ])
  lee('employees', [
    ficha(DANI, 'Dani@MPL.hn', E1), ficha(RITA, 'rita@mpl.hn', E1), ficha(ROSA, 'rosa@mpl.hn', E2),
    ficha(JEFE, 'jefe@mpl.hn', E1),
  ])
  lee('portal_users', [usuario('dani@mpl.hn'), usuario('rita@mpl.hn'), usuario('rosa@mpl.hn'), usuario('jefe@mpl.hn')])
  lee('user_portal_access', [
    accesoRrhh('dani@mpl.hn'), accesoRrhh('rita@mpl.hn'), accesoRrhh('rosa@mpl.hn'), accesoRrhh('jefe@mpl.hn'),
  ])
  lee('rrhh_caso_receptores', [
    { id: 'r1', empresa_id: E1, employee_id: RITA },
    { id: 'r2', empresa_id: E2, employee_id: ROSA },
  ])
})

// ── requireCasos ────────────────────────────────────────────────────────────────
describe('requireCasos', () => {
  it('requireCasos: el super admin sin fila de acceso no es admin explícito', async () => {
    m.portalUser = { email: 'ana@mpl.hn', active: true, is_super_admin: true, access: [] }
    expect((await requireCasos()).adminRrhhExplicito).toBe(false)
  })

  it('la fila explícita admin_rrhh de RRHH sí lo es; otro rol u otro portal, no', async () => {
    m.portalUser = { email: 'ana@mpl.hn', active: true, is_super_admin: false, access: [accesoRrhh('ana@mpl.hn', 'admin_rrhh')] }
    expect((await requireCasos()).adminRrhhExplicito).toBe(true)
    m.portalUser = { email: 'ana@mpl.hn', active: true, is_super_admin: false, access: [accesoRrhh('ana@mpl.hn', 'analista_rrhh')] }
    expect((await requireCasos()).adminRrhhExplicito).toBe(false)
    m.portalUser = { email: 'ana@mpl.hn', active: true, is_super_admin: false, access: [accesoRrhh('ana@mpl.hn', 'admin_rrhh', 'it-manager')] }
    expect((await requireCasos()).adminRrhhExplicito).toBe(false)
  })

  it('si no se encuentra el usuario del portal, no es admin explícito (y no revienta)', async () => {
    m.portalUser = null
    expect((await requireCasos()).adminRrhhExplicito).toBe(false)
  })

  it('un usuario del portal desactivado no es admin explícito aunque tenga la fila', async () => {
    m.portalUser = { email: 'ana@mpl.hn', active: false, is_super_admin: false, access: [accesoRrhh('ana@mpl.hn', 'admin_rrhh')] }
    expect((await requireCasos()).adminRrhhExplicito).toBe(false)
  })

  it('requireCasos: el ámbito son todas las empresas elegibles, no la franja', async () => {
    const ctx = await requireCasos()
    expect(ctx.ambito).toEqual(ambitoVarias([E1, E2]))
    expect(ctx.empresas).toEqual([E1, E2])
  })

  it('la ficha sale de la sesión; sin ficha es null', async () => {
    const ctx = await requireCasos()
    expect(ctx.employeeId).toBe(ANA)
    expect(ctx.email).toBe('ana@mpl.hn')
    expect(m.correoConsultado).toEqual(['Ana@MPL.hn'])
    m.employeeId = null
    expect((await requireCasos()).employeeId).toBeNull()
  })

  it('el error del guard se propaga y falloCasos lo traduce; uno ajeno se relanza', async () => {
    const e = new m.ErrorRrhh('sin_acceso', 'Sin acceso')
    m.falloGuard = e
    await expect(requireCasos()).rejects.toBe(e)
    expect(falloCasos(e)).toEqual({ ok: false, error: 'No tienes acceso a Recursos Humanos' })
    expect(falloCasos(new m.ErrorRrhh('no_autenticado', 'x'))).toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    expect(() => falloCasos(new Error('fetch failed'))).toThrow('fetch failed')
  })

  it('sin empresas no hay contexto: lanza sin_empresas', async () => {
    m.rrhh = { ...(m.rrhh as object), empresas: [] }
    await expect(requireCasos()).rejects.toMatchObject({ motivo: 'sin_empresas' })
  })

  it('CASO_NO_EXISTE es el único error hacia fuera', () => {
    expect(CASO_NO_EXISTE).toEqual({ ok: false, error: 'Ese caso no existe' })
  })

  it('quienMira lleva correo, ficha, admin explícito y empresas', () => {
    expect(quienMira(ctxDe('rita@mpl.hn', RITA, true))).toEqual({
      email: 'rita@mpl.hn', employeeId: RITA, adminRrhhExplicito: true, empresas: [E1, E2],
    })
  })
})

// ── leerCasos ───────────────────────────────────────────────────────────────────
describe('leerCasos', () => {
  it('leerCasos no pide descripción, resolución ni código', async () => {
    await leerCasos(AMBITO)
    const cols = doble.de('rrhh_casos', 'select')[0]!.columnas
    for (const c of ['descripcion', 'resolucion', 'codigo_hash', '*']) expect(cols).not.toContain(c)
  })

  it('leerCasos lee con ámbito y pide las hijas por ids de casos ya leídos', async () => {
    await leerCasos(AMBITO)
    expect(doble.de('rrhh_casos', 'select')[0]!.filtros).toContain(`in:empresa_id=[${E1}|${E2}]`)
    // Orden explícito: la paginación es estable por la columna única del final.
    expect(doble.de('rrhh_casos', 'select')[0]!.filtros).toEqual(expect.arrayContaining(['range:0-999', 'order:id']))
    for (const t of ['rrhh_caso_involucrados', 'rrhh_caso_designados', 'rrhh_caso_accesos']) {
      expect(doble.de(t, 'select')[0]!.filtros, t).toContain(`in:caso_id=[${C2}|${C1}]`)
    }
    expect(doble.de('rrhh_caso_designados', 'select')[0]!.filtros).toContain('is:quitado_dia=null')
    expect(doble.de('rrhh_caso_accesos', 'select')[0]!.filtros).toContain('eq:accion=excusarse')
    expect(doble.de('employees', 'select')[0]!.filtros).toEqual(expect.arrayContaining([
      `in:empresa_id=[${E1}|${E2}]`, `in:id=[${DANI}]`, 'eq:status=active',
    ]))
    expect(doble.de('portal_users', 'select')[0]!.filtros).toContain('in:email=[dani@mpl.hn]')
    expect(doble.de('user_portal_access', 'select')[0]!.filtros).toEqual(expect.arrayContaining([
      'in:user_id=[u-dani@mpl.hn]', 'eq:portal_id=rrhh',
    ]))
  })

  it('arma los hechos de cada caso, del día más nuevo al más viejo', async () => {
    expect(await leerCasos(AMBITO)).toEqual([
      {
        id: C2, empresaId: E2, tipo: 'queja', estado: 'nuevo', creadoDia: '2026-10-21', conNombre: false,
        hechos: { id: C2, empresaId: E2, estado: 'nuevo', reportadoPor: null, involucrados: [], designados: [], excusados: ['rosa@mpl.hn'] },
      },
      {
        id: C1, empresaId: E1, tipo: 'queja', estado: 'nuevo', creadoDia: '2026-10-20', conNombre: true,
        hechos: {
          id: C1, empresaId: E1, estado: 'nuevo', reportadoPor: ANA, involucrados: [BETO],
          designados: [{ employeeId: DANI, email: 'dani@mpl.hn', activo: true }], excusados: [],
        },
      },
    ])
  })

  it('una fila de otra empresa que se cuele se descarta, y con ella sus hijas', async () => {
    lee('rrhh_casos', [caso(C_OTRA, E3, '2026-10-21', ANA), caso(C1, E1, '2026-10-20', ANA)])
    const casos = await leerCasos(AMBITO)
    expect(casos.map(c => c.id)).toEqual([C1])
    expect(doble.de('rrhh_caso_involucrados', 'select')[0]!.filtros).toContain(`in:caso_id=[${C1}]`)
  })

  it('mismo día: desempata por id; nunca por el orden en que llegan', async () => {
    lee('rrhh_casos', [caso(C2, E1, '2026-10-20'), caso(C1, E1, '2026-10-20'), caso(C_OTRA, E2, '2026-10-19')])
    expect((await leerCasos(AMBITO)).map(c => c.id)).toEqual([C1, C2, C_OTRA])
  })

  it('con ids: los pide por id dentro del ámbito; un id que no es uuid no se consulta', async () => {
    await leerCasos(AMBITO, [C1.toUpperCase(), 'no-es-uuid'])
    const sel = doble.de('rrhh_casos', 'select')
    expect(sel).toHaveLength(1)
    expect(sel[0]!.filtros).toEqual(expect.arrayContaining([`in:empresa_id=[${E1}|${E2}]`, `in:id=[${C1}]`]))
  })

  it('con ids: solo devuelve los pedidos, aunque la base traiga otros', async () => {
    expect((await leerCasos(AMBITO, [C1])).map(c => c.id)).toEqual([C1])
  })

  it('una lista de ids vacía o sin uuids no consulta nada', async () => {
    expect(await leerCasos(AMBITO, [])).toEqual([])
    expect(await leerCasos(AMBITO, ['x'])).toEqual([])
    expect(doble.anotaciones).toEqual([])
  })

  it('los ids se piden por trozos de 80', async () => {
    const ids = Array.from({ length: 81 }, (_, i) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`)
    lee('rrhh_casos', ids.map(id => caso(id, E1, '2026-10-20')))
    expect(await leerCasos(AMBITO, ids)).toHaveLength(81)
    expect(doble.de('rrhh_casos', 'select')).toHaveLength(2)
    expect(doble.de('rrhh_caso_involucrados', 'select')).toHaveLength(2)
  })

  it('sin ids pagina más allá del max_rows, y las hijas van por trozos de 80', async () => {
    const ids = Array.from({ length: 1001 }, (_, i) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`)
    lee('rrhh_casos', ids.map(id => caso(id, E1, '2026-10-20')))
    expect(await leerCasos(AMBITO)).toHaveLength(1001)
    expect(doble.de('rrhh_casos', 'select').map(a => a.filtros.find(f => f.startsWith('range:')))).toEqual(['range:0-999', 'range:1000-1999'])
    for (const t of ['rrhh_caso_involucrados', 'rrhh_caso_designados', 'rrhh_caso_accesos']) {
      expect(doble.de(t, 'select'), t).toHaveLength(13)
    }
  })

  it('una hija que llega al max_rows lanza: quedaría incompleta sin decirlo', async () => {
    lee('rrhh_caso_involucrados', Array.from({ length: 1000 }, () => ({ caso_id: C1, employee_id: BETO })))
    await expect(leerCasos(AMBITO)).rejects.toThrow()
  })

  it.each([
    ['ficha inactiva', () => lee('employees', [ficha(DANI, 'dani@mpl.hn', E1, 'inactive')])],
    ['ficha de otra empresa', () => lee('employees', [ficha(DANI, 'dani@mpl.hn', E2)])],
    ['sin ficha en el padrón', () => lee('employees', [])],
    ['sin usuario del portal', () => lee('portal_users', [])],
    ['usuario del portal desactivado', () => lee('portal_users', [usuario('dani@mpl.hn', false)])],
    ['sin acceso a RRHH', () => lee('user_portal_access', [accesoRrhh('dani@mpl.hn', 'admin', 'it-manager')])],
  ])('un designado con %s cuenta como inactivo', async (_, preparar) => {
    preparar()
    const c1 = (await leerCasos(AMBITO)).find(c => c.id === C1)!
    expect(c1.hechos.designados).toHaveLength(1)
    expect(c1.hechos.designados[0]).toMatchObject({ employeeId: DANI, activo: false })
  })

  it('el designado super admin sin fila de RRHH puede entrar al portal: cuenta como activo', async () => {
    lee('portal_users', [usuario('dani@mpl.hn', true, true)])
    lee('user_portal_access', [])
    const c1 = (await leerCasos(AMBITO)).find(c => c.id === C1)!
    expect(c1.hechos.designados).toEqual([{ employeeId: DANI, email: 'dani@mpl.hn', activo: true }])
  })

  it.each([
    'rrhh_casos', 'rrhh_caso_involucrados', 'rrhh_caso_designados', 'rrhh_caso_accesos',
    'employees', 'portal_users', 'user_portal_access',
  ])('una lectura de %s que falla lanza, sin el detalle de la base', async (tabla) => {
    doble.lecturas.set(tabla, { data: null, error: { message: 'Failing row contains (ana@mpl.hn, hash)' } })
    const r = leerCasos(AMBITO)
    await expect(r).rejects.toThrow()
    await expect(r).rejects.not.toThrow(/ana@mpl\.hn|Failing/)
  })
})

// ── getReceptoresPorEmpresa ─────────────────────────────────────────────────────
describe('getReceptoresPorEmpresa', () => {
  it('lee con ámbito y agrupa por empresa', async () => {
    const r = await getReceptoresPorEmpresa(AMBITO)
    expect(doble.de('rrhh_caso_receptores', 'select')[0]!.filtros).toContain(`in:empresa_id=[${E1}|${E2}]`)
    expect(r).toEqual(new Map([
      [E1, [{ employeeId: RITA, email: 'rita@mpl.hn', empresaId: E1 }]],
      [E2, [{ employeeId: ROSA, email: 'rosa@mpl.hn', empresaId: E2 }]],
    ]))
  })

  it.each([
    ['ficha inactiva', () => lee('employees', [ficha(RITA, 'rita@mpl.hn', E1, 'inactive'), ficha(ROSA, 'rosa@mpl.hn', E2)])],
    ['ficha en otra empresa', () => lee('employees', [ficha(RITA, 'rita@mpl.hn', E2), ficha(ROSA, 'rosa@mpl.hn', E2)])],
    ['sin ficha', () => lee('employees', [ficha(ROSA, 'rosa@mpl.hn', E2)])],
    ['sin usuario', () => lee('portal_users', [usuario('rosa@mpl.hn')])],
    ['usuario desactivado', () => lee('portal_users', [usuario('rita@mpl.hn', false), usuario('rosa@mpl.hn')])],
    ['sin acceso a RRHH', () => lee('user_portal_access', [accesoRrhh('rita@mpl.hn', 'admin_rrhh', 'it-manager'), accesoRrhh('rosa@mpl.hn')])],
  ])('un receptor sin ficha activa o sin usuario activo no cuenta (%s)', async (_, preparar) => {
    preparar()
    const r = await getReceptoresPorEmpresa(AMBITO)
    expect(r.get(E1) ?? []).toEqual([])
    expect(r.get(E2)).toEqual([{ employeeId: ROSA, email: 'rosa@mpl.hn', empresaId: E2 }])
  })

  it('un receptor de una empresa fuera del ámbito que se cuele se descarta', async () => {
    lee('rrhh_caso_receptores', [{ id: 'r3', empresa_id: E3, employee_id: RITA }])
    lee('employees', [ficha(RITA, 'rita@mpl.hn', E3)])
    expect(await getReceptoresPorEmpresa(AMBITO)).toEqual(new Map())
  })

  it('una lectura de receptores que falla lanza', async () => {
    doble.lecturas.set('rrhh_caso_receptores', { data: null, error: { message: 'boom' } })
    await expect(getReceptoresPorEmpresa(AMBITO)).rejects.toThrow()
  })
})

// ── relacionConCaso y getEntorno ────────────────────────────────────────────────
describe('relacionConCaso', () => {
  it('relacionConCaso de un caso de otra empresa es null, igual que uno inexistente', async () => {
    const ana = ctxDe('ana@mpl.hn', ANA)
    lee('rrhh_casos', [caso(C_OTRA, E3, '2026-10-20', ANA)])
    expect(await relacionConCaso(ana, C_OTRA)).toBeNull()
    const ajeno = doble.anotaciones.map(a => [a.tabla, a.op, a.filtros])

    doble.anotaciones = []
    lee('rrhh_casos', [])
    expect(await relacionConCaso(ana, C_OTRA)).toBeNull()
    expect(doble.anotaciones.map(a => [a.tabla, a.op, a.filtros])).toEqual(ajeno)
  })

  it('un id que no es uuid es null sin consultar', async () => {
    expect(await relacionConCaso(ctxDe('ana@mpl.hn', ANA), 'C1')).toBeNull()
    expect(doble.anotaciones).toEqual([])
  })

  it('sin relación es null; el designado, la receptora y quien reportó con nombre la tienen', async () => {
    expect(await relacionConCaso(ctxDe('otra@mpl.hn', null, true), C1)).toBeNull()
    expect(await relacionConCaso(ctxDe('dani@mpl.hn', DANI), C1)).toMatchObject({ relacion: 'designado', caso: { id: C1 } })
    expect(await relacionConCaso(ctxDe('rita@mpl.hn', RITA), C1)).toMatchObject({ relacion: 'gestor' })
    expect(await relacionConCaso(ctxDe('ana@mpl.hn', ANA), C1.toUpperCase())).toMatchObject({ relacion: 'reportante' })
  })

  it('la receptora de otra empresa no tiene relación con el caso', async () => {
    expect(await relacionConCaso(ctxDe('rosa@mpl.hn', ROSA), C1)).toBeNull()
  })

  it('la jefatura de un involucrado no tiene relación aunque sea receptora', async () => {
    lee('rrhh_caso_receptores', [{ id: 'r4', empresa_id: E1, employee_id: JEFE }])
    lee('rrhh_caso_designados', [])
    expect(await relacionConCaso(ctxDe('jefe@mpl.hn', JEFE), C1)).toBeNull()
  })

  it('el designado que se excusó deja de tener relación', async () => {
    lee('rrhh_caso_accesos', [{ caso_id: C1, actor_email: 'dani@mpl.hn', accion: 'excusarse' }])
    expect(await relacionConCaso(ctxDe('dani@mpl.hn', DANI), C1)).toBeNull()
  })

  it('en un hueco, el admin_rrhh explícito con ficha es respaldo', async () => {
    lee('rrhh_caso_designados', [])
    lee('rrhh_caso_receptores', [])
    expect(await relacionConCaso(ctxDe('dani@mpl.hn', DANI, true), C1)).toMatchObject({ relacion: 'respaldo' })
  })

  it('el designado cuya ficha ya no está abre el hueco para el respaldo', async () => {
    lee('employees', [ficha(JEFE, 'jefe@mpl.hn', E1)])
    lee('rrhh_caso_receptores', [])
    const otro = '12121212-1212-4121-8121-121212121212'
    expect(await relacionConCaso(ctxDe('admin@mpl.hn', otro, true), C1)).toMatchObject({ relacion: 'respaldo' })
  })

  it('con casos y el organigrama vacío, lanza: no se puede comprobar la cadena de mando', async () => {
    m.aristas = []
    await expect(relacionConCaso(ctxDe('dani@mpl.hn', DANI), C1)).rejects.toThrow()
    await expect(getEntorno(ctxDe('dani@mpl.hn', DANI))).rejects.toThrow()
  })

  it('getEntorno trae los casos, los receptores y el organigrama', async () => {
    const e = await getEntorno(ctxDe('rita@mpl.hn', RITA), [C1])
    expect(e.casos.map(c => c.id)).toEqual([C1])
    expect(e.receptores.get(E1)).toEqual([{ employeeId: RITA, email: 'rita@mpl.hn', empresaId: E1 }])
    expect(e.aristas).toBe(m.aristas)
  })

  // PostgREST corta en max_rows (1000) sin avisar: con 1000 aristas el organigrama puede estar a
  // medias y faltar la de un involucrado, y su jefatura vería el caso.
  const organigrama = (n: number) => Array.from({ length: n }, (_, i) => ({
    id: `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`, jefe_id: null,
  }))

  it('con 999 aristas el organigrama está completo', async () => {
    m.aristas = organigrama(999)
    await expect(getEntorno(ctxDe('rita@mpl.hn', RITA))).resolves.toMatchObject({ aristas: m.aristas })
  })

  it('con 1000 aristas o más, lanza: el organigrama pudo llegar recortado', async () => {
    m.aristas = organigrama(1000)
    await expect(getEntorno(ctxDe('rita@mpl.hn', RITA))).rejects.toThrow()
    await expect(relacionConCaso(ctxDe('rita@mpl.hn', RITA), C1)).rejects.toThrow()
    m.aristas = organigrama(1500)
    await expect(getEntorno(ctxDe('rita@mpl.hn', RITA))).rejects.toThrow()
  })
})

// ── Correos que no caben en un in() ─────────────────────────────────────────────
describe('correos con comillas o barra invertida', () => {
  it.each(['ri"ta@mpl.hn', 'ri\\ta@mpl.hn'])('el receptor con %s no cuenta, no viaja en un in() y no tumba a los demás', async (correo) => {
    lee('employees', [ficha(RITA, correo, E1), ficha(ROSA, 'rosa@mpl.hn', E2)])
    lee('portal_users', [usuario(correo), usuario('rosa@mpl.hn')])
    lee('user_portal_access', [accesoRrhh(correo), accesoRrhh('rosa@mpl.hn')])
    const r = await getReceptoresPorEmpresa(AMBITO)
    expect(r.get(E1) ?? []).toEqual([])
    expect(r.get(E2)).toEqual([{ employeeId: ROSA, email: 'rosa@mpl.hn', empresaId: E2 }])
    const filtros = [...doble.de('portal_users', 'select'), ...doble.de('user_portal_access', 'select')].flatMap(a => a.filtros)
    expect(filtros.length).toBeGreaterThan(0)
    for (const f of filtros) expect(f).not.toContain(correo)
    expect(doble.de('portal_users', 'select')[0]!.filtros).toContain('in:email=[rosa@mpl.hn]')
  })
})

// ── filaMinima ──────────────────────────────────────────────────────────────────
describe('filaMinima', () => {
  it('lleva solo id, tipo, semana, con nombre o anónimo, estado y designados', async () => {
    const [c1] = await leerCasos(AMBITO, [C1])
    const f = filaMinima(c1!, 'gestor', m.aristas)!
    expect(Object.keys(f).sort()).toEqual(['conNombre', 'designados', 'estado', 'id', 'semana', 'tipo'])
    // 2026-10-20 es martes: la semana es la del lunes 19; nunca el día exacto.
    expect(f).toEqual({ id: C1, tipo: 'queja', semana: '2026-10-19', conNombre: true, estado: 'nuevo', designados: [DANI] })
    const texto = JSON.stringify(f)
    for (const prohibido of [ANA, BETO, '2026-10-20']) expect(texto).not.toContain(prohibido)
  })

  it('los designados inactivos no salen', async () => {
    lee('employees', [ficha(DANI, 'dani@mpl.hn', E1, 'inactive')])
    const [c1] = await leerCasos(AMBITO, [C1])
    expect(filaMinima(c1!, 'receptor', m.aristas)!.designados).toEqual([])
  })

  it('un designado en conflicto (se excusó) no sale aunque su designación siga vigente', async () => {
    lee('rrhh_caso_accesos', [{ caso_id: C1, actor_email: 'dani@mpl.hn', accion: 'excusarse' }])
    const [c1] = await leerCasos(AMBITO, [C1])
    expect(filaMinima(c1!, 'receptor', m.aristas)!.designados).toEqual([])
  })

  it('sin ver_fila no hay fila: ni quien reportó ni quien no tiene relación', async () => {
    const [c1] = await leerCasos(AMBITO, [C1])
    expect(filaMinima(c1!, 'reportante', m.aristas)).toBeNull()
    expect(filaMinima(c1!, 'ninguna', m.aristas)).toBeNull()
    for (const r of ['designado', 'receptor', 'gestor', 'respaldo'] as const) expect(filaMinima(c1!, r, m.aristas)).not.toBeNull()
  })
})

// ── registrarAcceso ─────────────────────────────────────────────────────────────
describe('registrarAcceso', () => {
  const ERROR = 'No se pudo registrar el acceso al caso'
  const resuelto = async (relacion: Relacion) => ({ caso: (await leerCasos(AMBITO, [C1]))[0]!, relacion })

  it('el actor sale de la sesión y el caso de la relación ya resuelta; sin hora del lado de la app', async () => {
    const rita = ctxDe('Rita@MPL.hn ', RITA)
    expect(await registrarAcceso(rita, await resuelto('receptor'), 'abrir')).toBeNull()
    expect(await registrarAcceso(rita, await resuelto('receptor'), 'designar', DANI.toUpperCase())).toBeNull()
    expect(doble.de('rrhh_caso_accesos', 'insert').map(a => a.payload)).toEqual([
      { caso_id: C1, actor_email: 'rita@mpl.hn', accion: 'abrir', objetivo_employee_id: null },
      { caso_id: C1, actor_email: 'rita@mpl.hn', accion: 'designar', objetivo_employee_id: DANI },
    ])
  })

  it.each([
    ['abrir', ['receptor', 'designado'], ['gestor', 'respaldo', 'reportante', 'ninguna']],
    ['no_involucrado', ['receptor', 'gestor', 'designado', 'respaldo'], ['reportante', 'ninguna']],
    ['excusarse', ['receptor', 'gestor', 'designado', 'respaldo'], ['reportante', 'ninguna']],
    ['cambiar_estado', ['designado', 'receptor', 'gestor', 'respaldo'], ['reportante', 'ninguna']],
  ] as const)('%s exige una relación coherente', async (accion, si, no) => {
    const ctx = ctxDe('rita@mpl.hn', RITA)
    for (const r of si) expect(await registrarAcceso(ctx, await resuelto(r), accion), r).toBeNull()
    for (const r of no) expect(await registrarAcceso(ctx, await resuelto(r), accion), r).toBe(ERROR)
    expect(doble.de('rrhh_caso_accesos', 'insert')).toHaveLength(si.length)
  })

  it.each(['designar', 'quitar_designado'] as const)('%s exige poder designar y un objetivo', async (accion) => {
    const ctx = ctxDe('rita@mpl.hn', RITA)
    for (const r of ['receptor', 'gestor', 'respaldo'] as const) expect(await registrarAcceso(ctx, await resuelto(r), accion, DANI), r).toBeNull()
    for (const r of ['designado', 'reportante', 'ninguna'] as const) expect(await registrarAcceso(ctx, await resuelto(r), accion, DANI), r).toBe(ERROR)
    expect(await registrarAcceso(ctx, await resuelto('receptor'), accion)).toBe(ERROR)
    expect(await registrarAcceso(ctx, await resuelto('receptor'), accion, 'x')).toBe(ERROR)
    expect(doble.de('rrhh_caso_accesos', 'insert')).toHaveLength(3)
  })

  it('una acción sin objetivo no lo acepta', async () => {
    expect(await registrarAcceso(ctxDe('rita@mpl.hn', RITA), await resuelto('receptor'), 'abrir', DANI)).toBe(ERROR)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('si la base falla devuelve un error genérico, sin el detalle', async () => {
    doble.escrituras.set('rrhh_caso_accesos', { data: null, error: { message: 'Failing row contains (rita@mpl.hn)' } })
    expect(await registrarAcceso(ctxDe('rita@mpl.hn', RITA), await resuelto('receptor'), 'abrir')).toBe(ERROR)
  })

  it('una acción desconocida, un caso sin uuid o una sesión sin correo no se escriben', async () => {
    const r = await resuelto('designado')
    expect(await registrarAcceso(ctxDe('rita@mpl.hn', RITA), r, 'borrar' as never)).toBe(ERROR)
    expect(await registrarAcceso(ctxDe('rita@mpl.hn', RITA), { ...r, caso: { ...r.caso, id: 'x' } }, 'abrir')).toBe(ERROR)
    expect(await registrarAcceso(ctxDe('  ', RITA), r, 'abrir')).toBe(ERROR)
    expect(doble.escriturasHechas()).toEqual([])
  })
})

// ── Sin consola fuera de registro.ts ────────────────────────────────────────────
describe('consola', () => {
  it.each(['casos-server.ts', 'guard-casos.ts'])('%s no usa console', (archivo) => {
    const codigo = readFileSync(join(__dirname, archivo), 'utf8')
      .split(/\r?\n/)
      .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n')
    expect(codigo.length).toBeGreaterThan(0)
    expect(codigo).not.toMatch(/\bconsole\s*\./)
  })
})

