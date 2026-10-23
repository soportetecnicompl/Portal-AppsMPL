import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from '../tramites/doble-supabase'

/**
 * La lista de receptores de casos (Ruling 5): solo el super admin la edita, nadie se agrega a sí
 * mismo y cada alta y baja queda en `rrhh_caso_receptores_cambios`, sin un solo dato de casos.
 */

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  email: '',
  employeeId: null as string | null,
  portalUser: null as unknown,
  sinEmpresas: false,
  revalidatePath: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/auth', () => ({ auth: async () => (m.email ? { user: { email: m.email } } : null) }))
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => ({
    email: m.email, perms: {}, alcance: { tipo: 'propio' },
    empresas: m.sinEmpresas ? [] : [{ id: E1, nombre: 'MPL' }, { id: E2, nombre: 'AISA' }], puedeVerConsolidado: false,
  }),
  miColaboradorId: async () => m.employeeId,
  getAristasMando: async () => [],
}))
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: async () => m.portalUser }))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))

const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'
const E3 = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3' // fuera del ámbito

const { agregarReceptorCasos, quitarReceptorCasos } = await import('./receptores-actions')
const { esSuperAdminActivo, getCandidatosReceptor, getReceptores } = await import('./receptores-server')

const SUPER = '10101010-1010-4010-8010-101010101010' // super admin con ficha en E1
const ADMIN = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0' // admin_rrhh explícito, no super admin
const RITA = '55555555-5555-4555-8555-555555555555' // analista de E1
const ROSA = '66666666-6666-4666-8666-666666666666' // analista de E2
const ABEL = '67676767-6767-4767-8767-676767676767' // analista de E2, su nombre va antes que los de E1
const SIN_USUARIO = '77777777-7777-4777-8777-777777777777' // ficha activa, sin usuario del portal
const USUARIO_INACTIVO = '88888888-8888-4888-8888-888888888888' // usuario del portal desactivado
const SIN_RRHH = '99999999-9999-4999-8999-999999999999' // usuario activo sin acceso a RRHH
const DE_BAJA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' // ficha inactiva
const FUERA = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1' // ficha en E3
const YA_NO_ESTA = 'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd' // receptor cuya ficha ya no está en el padrón
const R1 = '0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a'
const R2 = '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b'
const R3 = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c'
const R4 = '0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e'
const R_OTRA = '0d0d0d0d-0d0d-4d0d-8d0d-0d0d0d0d0d0d'

const SOLO_SUPER = { ok: false, error: 'Solo el administrador del portal edita los receptores' }
const A_SI_MISMO = { ok: false, error: 'No puedes agregarte a ti mismo como receptor' }
const REPETIDO = { ok: false, error: 'Esa persona ya es receptora en su empresa' }
const NO_CANDIDATA = { ok: false, error: 'Esa persona no puede ser receptora' }
const NO_EXISTE = { ok: false, error: 'Ese receptor no existe' }
const ERROR = { ok: false, error: 'No se pudo cambiar la lista de receptores, inténtalo de nuevo' }
const SIN_EMPRESAS = { ok: false, error: 'No se pudo comprobar tu acceso, inténtalo de nuevo' }

interface Ficha { id: string; email: string; nombre: string; empresa: string; status?: string; usuario?: 'activo' | 'inactivo' | 'no'; rrhh?: boolean; superAdmin?: boolean }
const FICHAS: Ficha[] = [
  { id: SUPER, email: 'superadmin@prueba.local', nombre: 'Sara Super', empresa: E1, superAdmin: true, rrhh: false },
  { id: ADMIN, email: 'admin@prueba.local', nombre: 'Adela Admin', empresa: E1 },
  { id: RITA, email: 'rita@prueba.local', nombre: 'Rita Receptora', empresa: E1 },
  { id: ROSA, email: 'rosa@prueba.local', nombre: 'Rosa Paz', empresa: E2 },
  { id: ABEL, email: 'abel@prueba.local', nombre: 'Abel Dos', empresa: E2 },
  { id: SIN_USUARIO, email: 'sinusuario@prueba.local', nombre: 'Saúl Sinusuario', empresa: E1, usuario: 'no' },
  { id: USUARIO_INACTIVO, email: 'inactivo@prueba.local', nombre: 'Iván Inactivo', empresa: E1, usuario: 'inactivo' },
  { id: SIN_RRHH, email: 'sinrrhh@prueba.local', nombre: 'Sofía Sinrrhh', empresa: E1, rrhh: false },
  { id: DE_BAJA, email: 'baja@prueba.local', nombre: 'Bea Baja', empresa: E1, status: 'inactive' },
  { id: FUERA, email: 'fuera@otra.hn', nombre: 'Fulana Fuera', empresa: E3 },
]
const f = (id: string) => FICHAS.find(x => x.id === id)!

let receptores: Record<string, unknown>[]

function como(id: string, o: { superAdmin?: boolean; activo?: boolean; rol?: string | null } = {}) {
  const x = f(id)
  m.email = x.email
  m.employeeId = x.id
  m.portalUser = {
    email: x.email, active: o.activo ?? true, is_super_admin: o.superAdmin ?? x.superAdmin === true,
    access: o.rol ? [{ portal_id: 'rrhh', role: o.rol }] : [],
  }
}
const comoSuper = () => como(SUPER)

const sinEfectos = () => {
  expect(doble.escriturasHechas()).toEqual([])
  expect(m.revalidatePath).not.toHaveBeenCalled()
}

let consola: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  doble.reiniciar()
  m.revalidatePath.mockClear()
  m.sinEmpresas = false
  receptores = [
    { id: R1, empresa_id: E1, employee_id: RITA },
    { id: R2, empresa_id: E1, employee_id: YA_NO_ESTA },
    { id: R3, empresa_id: E1, employee_id: DE_BAJA },
    { id: R4, empresa_id: E2, employee_id: ABEL },
    { id: R_OTRA, empresa_id: E3, employee_id: FUERA },
  ]
  const lee = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })
  lee('rrhh_caso_receptores', receptores)
  lee('employees', FICHAS.map(x => {
    const [first_name, last_name] = x.nombre.split(' ')
    return { id: x.id, email: x.email, empresa_id: x.empresa, first_name, last_name, status: x.status ?? 'active' }
  }))
  const conUsuario = FICHAS.filter(x => x.usuario !== 'no')
  lee('portal_users', conUsuario.map(x => ({
    id: `u-${x.id}`, email: x.email, active: x.usuario !== 'inactivo', is_super_admin: x.superAdmin === true,
  })))
  lee('user_portal_access', conUsuario.filter(x => x.rrhh !== false).map((x, i) => ({
    id: `upa-${i}`, user_id: `u-${x.id}`, portal_id: 'rrhh', role: 'analista_rrhh',
  })))
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  consola.mockRestore()
  vi.restoreAllMocks()
})

/**
 * El doble responde igual a toda escritura de una tabla: esto hace fallar solo la operación `op`
 * de `tabla` (la última anotada), para probar el deshacer.
 */
function fallaSolo(tabla: string, op: 'insert' | 'delete') {
  const original = doble.escrituras.get.bind(doble.escrituras)
  vi.spyOn(doble.escrituras, 'get').mockImplementation((t: string) => {
    const ultima = doble.anotaciones[doble.anotaciones.length - 1]
    if (t === tabla && ultima?.tabla === tabla && ultima.op === op) return { data: null, error: { message: 'x' } }
    return original(t)
  })
}

// ── Solo el super admin ─────────────────────────────────────────────────────────
describe('quién edita la lista', () => {
  it('un admin_rrhh que no es super admin no agrega ni quita, y no escribe nada', async () => {
    como(ADMIN, { rol: 'admin_rrhh' })
    expect(await agregarReceptorCasos(RITA)).toEqual(SOLO_SUPER)
    // El guard va antes que la validación: un id no válido tampoco le dice nada.
    expect(await agregarReceptorCasos('no-es-uuid')).toEqual(SOLO_SUPER)
    expect(await quitarReceptorCasos(R1)).toEqual(SOLO_SUPER)
    sinEfectos()
  })

  it('un super admin sin empresas no pasa la puerta de Casos y no escribe nada', async () => {
    comoSuper()
    m.sinEmpresas = true
    expect(await agregarReceptorCasos(RITA)).toEqual(SIN_EMPRESAS)
    expect(await quitarReceptorCasos(R1)).toEqual(SIN_EMPRESAS)
    sinEfectos()
  })

  it('un super admin desactivado o una sesión sin correo tampoco', async () => {
    como(SUPER, { activo: false })
    expect(await agregarReceptorCasos(RITA)).toEqual(SOLO_SUPER)
    expect(await quitarReceptorCasos(R1)).toEqual(SOLO_SUPER)
    m.email = ''
    m.portalUser = null
    expect(await agregarReceptorCasos(RITA)).toEqual(SOLO_SUPER)
    expect(await quitarReceptorCasos(R1)).toEqual(SOLO_SUPER)
    sinEfectos()
  })

  it('esSuperAdminActivo solo es cierto para un super admin activo', async () => {
    comoSuper()
    expect(await esSuperAdminActivo('superadmin@prueba.local')).toBe(true)
    como(SUPER, { activo: false })
    expect(await esSuperAdminActivo('superadmin@prueba.local')).toBe(false)
    como(ADMIN, { rol: 'admin_rrhh' })
    expect(await esSuperAdminActivo('admin@prueba.local')).toBe(false)
    m.portalUser = null
    expect(await esSuperAdminActivo('nadie@prueba.local')).toBe(false)
  })
})

// ── Agregar ─────────────────────────────────────────────────────────────────────
describe('agregarReceptorCasos', () => {
  it('el super admin agrega en la empresa de la ficha y deja el cambio registrado', async () => {
    comoSuper()
    expect(await agregarReceptorCasos(RITA)).toEqual({ ok: true })
    expect(doble.de('rrhh_caso_receptores', 'insert').map(a => a.payload)).toEqual([{ employee_id: RITA, empresa_id: E1 }])
    const cambios = doble.de('rrhh_caso_receptores_cambios', 'insert')
    expect(cambios).toHaveLength(1)
    expect(cambios[0]!.payload).toMatchObject({ accion: 'agregar', por_email: 'superadmin@prueba.local' })
    // Ni un dato de casos: solo quién, dónde, qué y quién lo hizo.
    expect(cambios[0]!.payload).toEqual({ employee_id: RITA, accion: 'agregar', por_email: 'superadmin@prueba.local', empresa_id: E1 })
    expect(doble.escriturasHechas().map(a => a.tabla)).toEqual(['rrhh_caso_receptores', 'rrhh_caso_receptores_cambios'])
    expect(m.revalidatePath).toHaveBeenCalled()
  })

  it('la empresa es la de la ficha, no la primera del ámbito', async () => {
    comoSuper()
    expect(await agregarReceptorCasos(ROSA.toUpperCase())).toEqual({ ok: true })
    expect(doble.de('rrhh_caso_receptores', 'insert')[0]!.payload).toEqual({ employee_id: ROSA, empresa_id: E2 })
    expect(doble.de('rrhh_caso_receptores_cambios', 'insert')[0]!.payload).toMatchObject({ employee_id: ROSA, empresa_id: E2 })
  })

  it('nadie se agrega a sí mismo, tampoco el super admin', async () => {
    comoSuper()
    expect(await agregarReceptorCasos(SUPER)).toEqual(A_SI_MISMO)
    // Aunque el correo de la ficha venga con otra caja o espacios, y aunque la sesión no tenga ficha.
    doble.lecturas.set('employees', { data: [{ id: SUPER, email: ' SuperAdmin@Prueba.local ', empresa_id: E1, first_name: 'Sara', last_name: 'Super', status: 'active' }], error: null })
    m.employeeId = null
    expect(await agregarReceptorCasos(SUPER)).toEqual(A_SI_MISMO)
    sinEfectos()
  })

  it('el id no válido, la ficha de baja, fuera del ámbito o sin usuario activo con RRHH no se agregan', async () => {
    comoSuper()
    for (const id of ['no-es-uuid', DE_BAJA, FUERA, SIN_USUARIO, USUARIO_INACTIVO, SIN_RRHH, YA_NO_ESTA]) {
      expect(await agregarReceptorCasos(id), id).toEqual(NO_CANDIDATA)
    }
    expect(await agregarReceptorCasos(42 as never)).toEqual(NO_CANDIDATA)
    sinEfectos()
  })

  it('una persona repetida en su empresa da su mensaje y no registra nada', async () => {
    comoSuper()
    doble.escrituras.set('rrhh_caso_receptores', {
      data: null, error: { message: 'duplicate key value violates unique constraint "rrhh_caso_receptores_unico"' },
    })
    expect(await agregarReceptorCasos(RITA)).toEqual(REPETIDO)
    expect(doble.de('rrhh_caso_receptores_cambios')).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('otro error de la base sale genérico, sin el detalle', async () => {
    comoSuper()
    doble.escrituras.set('rrhh_caso_receptores', { data: null, error: { message: 'Failing row contains (rita@prueba.local)' } })
    const r = await agregarReceptorCasos(RITA)
    expect(r).toEqual(ERROR)
    expect(doble.de('rrhh_caso_receptores_cambios')).toEqual([])
    expect(consola).toHaveBeenCalledWith('[casos] falló: receptores')
    expect(JSON.stringify(consola.mock.calls)).not.toContain('rita')
  })

  it('si el cambio no se registra, el alta se deshace y la acción falla', async () => {
    comoSuper()
    doble.escrituras.set('rrhh_caso_receptores_cambios', { data: null, error: { message: 'Failing row contains (x)' } })
    expect(await agregarReceptorCasos(RITA)).toEqual(ERROR)
    const borrados = doble.de('rrhh_caso_receptores', 'delete')
    expect(borrados).toHaveLength(1)
    expect(borrados[0]!.filtros).toContain('eq:id=nuevo')
    expect(m.revalidatePath).not.toHaveBeenCalled()
    expect(consola).toHaveBeenCalledWith('[casos] falló: receptores')
    expect(consola).not.toHaveBeenCalledWith('[casos] falló: receptores-sin-registro')
  })

  it('si tampoco se puede deshacer el alta, queda anotado que hubo un cambio sin registro', async () => {
    comoSuper()
    doble.escrituras.set('rrhh_caso_receptores_cambios', { data: null, error: { message: 'x' } })
    fallaSolo('rrhh_caso_receptores', 'delete')
    expect(await agregarReceptorCasos(RITA)).toEqual(ERROR)
    expect(doble.de('rrhh_caso_receptores', 'delete')).toHaveLength(1)
    expect(consola).toHaveBeenCalledWith('[casos] falló: receptores-sin-registro')
  })
})

// ── Quitar ──────────────────────────────────────────────────────────────────────
describe('quitarReceptorCasos', () => {
  it('quitar deja el cambio registrado', async () => {
    comoSuper()
    expect(await quitarReceptorCasos(R1.toUpperCase())).toEqual({ ok: true })
    const borrados = doble.de('rrhh_caso_receptores', 'delete')
    expect(borrados).toHaveLength(1)
    expect(borrados[0]!.filtros).toContain(`eq:id=${R1}`)
    expect(doble.de('rrhh_caso_receptores_cambios', 'insert').map(a => a.payload)).toEqual([
      { employee_id: RITA, accion: 'quitar', por_email: 'superadmin@prueba.local', empresa_id: E1 },
    ])
    expect(doble.escriturasHechas().map(a => `${a.tabla}:${a.op}`)).toEqual([
      'rrhh_caso_receptores:delete', 'rrhh_caso_receptores_cambios:insert',
    ])
    expect(m.revalidatePath).toHaveBeenCalled()
  })

  it('un receptor inexistente, de otra empresa o con id no válido no se quita', async () => {
    comoSuper()
    for (const id of ['no-es-uuid', R_OTRA, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']) {
      expect(await quitarReceptorCasos(id), id).toEqual(NO_EXISTE)
    }
    sinEfectos()
  })

  it('si la baja no se registra, el receptor vuelve y la acción falla', async () => {
    comoSuper()
    doble.escrituras.set('rrhh_caso_receptores_cambios', { data: null, error: { message: 'Failing row contains (x)' } })
    expect(await quitarReceptorCasos(R1)).toEqual(ERROR)
    expect(doble.escriturasHechas().map(a => `${a.tabla}:${a.op}`)).toEqual([
      'rrhh_caso_receptores:delete', 'rrhh_caso_receptores_cambios:insert', 'rrhh_caso_receptores:insert',
    ])
    expect(doble.de('rrhh_caso_receptores', 'insert')[0]!.payload).toEqual({ employee_id: RITA, empresa_id: E1 })
    expect(m.revalidatePath).not.toHaveBeenCalled()
    expect(consola).not.toHaveBeenCalledWith('[casos] falló: receptores-sin-registro')
  })

  it('si tampoco se puede reinsertar, queda anotado que hubo un cambio sin registro', async () => {
    comoSuper()
    doble.escrituras.set('rrhh_caso_receptores_cambios', { data: null, error: { message: 'x' } })
    fallaSolo('rrhh_caso_receptores', 'insert')
    expect(await quitarReceptorCasos(R1)).toEqual(ERROR)
    expect(doble.de('rrhh_caso_receptores', 'insert')).toHaveLength(1)
    expect(consola).toHaveBeenCalledWith('[casos] falló: receptores-sin-registro')
  })

  it('si la baja falla en la base, nada se registra', async () => {
    comoSuper()
    doble.escrituras.set('rrhh_caso_receptores', { data: [], error: null })
    expect(await quitarReceptorCasos(R1)).toEqual(ERROR)
    expect(doble.de('rrhh_caso_receptores_cambios')).toEqual([])
  })
})

// ── Lecturas ────────────────────────────────────────────────────────────────────
describe('lecturas de la lista', () => {
  const AMBITO = ambitoVarias([E1, E2])
  beforeEach(() => comoSuper())

  it('solo el super admin activo lee la lista y los candidatos: el resto falla cerrado sin leer nada', async () => {
    for (const quien of [() => como(ADMIN, { rol: 'admin_rrhh' }), () => como(SUPER, { activo: false }), () => { m.email = ''; m.portalUser = null }]) {
      quien()
      await expect(getReceptores(AMBITO)).rejects.toThrow()
      await expect(getCandidatosReceptor(AMBITO, 'admin@prueba.local')).rejects.toThrow()
    }
    expect(doble.anotaciones).toEqual([])
  })

  it('getReceptores trae la lista del ámbito y marca quién ya no cumple', async () => {
    expect(await getReceptores(AMBITO)).toEqual([
      { id: R3, empresaId: E1, employeeId: DE_BAJA, nombre: 'Bea Baja', vigente: false },
      { id: R2, empresaId: E1, employeeId: YA_NO_ESTA, nombre: 'Persona que ya no está en el padrón', vigente: false },
      { id: R1, empresaId: E1, employeeId: RITA, nombre: 'Rita Receptora', vigente: true },
      // Por empresa primero: Abel va después aunque su nombre vaya antes.
      { id: R4, empresaId: E2, employeeId: ABEL, nombre: 'Abel Dos', vigente: true },
    ])
  })

  it('getReceptores: con el usuario desactivado o la ficha en otra empresa, ya no cumple', async () => {
    receptores.splice(0, receptores.length,
      { id: R1, empresa_id: E1, employee_id: USUARIO_INACTIVO },
      { id: R2, empresa_id: E2, employee_id: RITA },
    )
    expect((await getReceptores(AMBITO)).map(r => [r.employeeId, r.vigente])).toEqual([
      [USUARIO_INACTIVO, false], [RITA, false],
    ])
  })

  it('getReceptores lanza si la lectura falla', async () => {
    doble.lecturas.set('rrhh_caso_receptores', { data: null, error: { message: 'x' } })
    await expect(getReceptores(AMBITO)).rejects.toThrow()
  })

  it('getCandidatosReceptor deja fuera a quien edita y a quien no tiene usuario activo con RRHH', async () => {
    const candidatos = await getCandidatosReceptor(AMBITO, ' SuperAdmin@prueba.local ')
    expect(candidatos).toEqual([
      { employeeId: ABEL, nombre: 'Abel Dos', empresaId: E2 },
      { employeeId: ADMIN, nombre: 'Adela Admin', empresaId: E1 },
      { employeeId: RITA, nombre: 'Rita Receptora', empresaId: E1 },
      { employeeId: ROSA, nombre: 'Rosa Paz', empresaId: E2 },
    ])
  })

  it('getCandidatosReceptor lanza si la lectura falla', async () => {
    doble.lecturas.set('employees', { data: null, error: { message: 'x' } })
    await expect(getCandidatosReceptor(AMBITO, 'superadmin@prueba.local')).rejects.toThrow()
  })
})

// ── Las fuentes ─────────────────────────────────────────────────────────────────
describe('receptores-actions.ts y receptores-server.ts', () => {
  const codigoDe = (archivo: string) => readFileSync(join(__dirname, archivo), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map(l => l.replace(/\/\/.*$/, ''))

  it('las acciones no pasan por logActivity', () => {
    for (const archivo of ['receptores-actions.ts', 'receptores-server.ts']) {
      const codigo = codigoDe(archivo).join('\n')
      for (const prohibido of ['logActivity', 'activity_log', 'rrhh_movimientos', 'console.', 'details']) {
        expect(codigo, `${archivo}: ${prohibido}`).not.toContain(prohibido)
      }
    }
  })

  it('receptores-actions.ts solo exporta funciones async', () => {
    const lineas = codigoDe('receptores-actions.ts').map(l => l.trim())
    expect(lineas[0]).toBe("'use server'")
    const exports = lineas.filter(l => /^export\b/.test(l))
    expect(exports).toHaveLength(2)
    for (const l of exports) expect(l).toMatch(/^export async function \w+/)
  })

  it('receptores-server.ts es solo de servidor', () => {
    expect(codigoDe('receptores-server.ts')[0]).toBe("import 'server-only'")
  })
})
