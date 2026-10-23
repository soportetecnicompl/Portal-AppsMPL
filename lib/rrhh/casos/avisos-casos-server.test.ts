import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { doble } from '../tramites/doble-supabase'

/**
 * Los avisos de casos (Ruling 4, Review Focus 1 y 4): lo que origina quien reporta se avisa en la
 * corrida diaria, nunca al momento (la hora del aviso no delata la del reporte); lo que origina RRHH,
 * al momento. Cada aviso es genérico: ni el id del caso, ni nombres, ni tipo, ni contenido; y un fallo
 * deja solo la etapa en el registro.
 */

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  email: '',
  employeeId: null as string | null,
  portalUser: null as unknown,
  rrhh: null as unknown,
  aristas: [] as { id: string; jefe_id: string | null }[],
  correos: new Map<string, string>(),
  programados: [] as (() => unknown)[],
  revalidatePath: vi.fn(),
  enviar: vi.fn(),
  config: { apiKey: 'k', remitente: 'rrhh@mpl.hn' } as { apiKey: string; remitente: string } | { error: string },
  empresas: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/auth', () => ({ auth: async () => null }))
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => m.rrhh,
  miColaboradorId: async () => m.employeeId,
  getAristasMando: async () => m.aristas,
  getEmployeeIdsPorEmails: async (correos: readonly string[]) =>
    new Map(correos.flatMap(c => (m.correos.has(c) ? [[c, m.correos.get(c)!] as const] : []))),
}))
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: async () => m.portalUser }))
vi.mock('@/lib/empresas/queries', () => ({ getEmpresas: m.empresas }))
vi.mock('@/lib/correo', () => ({ enviarCorreo: m.enviar, validarConfigCorreo: () => m.config }))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { m.programados.push(fn) } }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-21' }))

const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'

const { avisarNovedadCaso, correrAvisosDeCasos } = await import('./avisos-casos-server')
const { designarEnCaso, escribirEnCaso, resolverCaso } = await import('./atencion-actions')
const { reportarCaso, responderMiCaso } = await import('./casos-actions')

// ── El mundo de prueba ──────────────────────────────────────────────────────────
const ANA = '11111111-1111-4111-8111-111111111111' // reporta con nombre
const COLAB1 = '22222222-2222-4222-8222-222222222222' // involucrada
const JEFA = '33333333-3333-4333-8333-333333333333' // jefatura de COLAB1, receptora de E1
const RITA = '55555555-5555-4555-8555-555555555555' // receptora de E1
const ROSA = '66666666-6666-4666-8666-666666666666' // receptora de E2
const DANI = '8d8d8d8d-8d8d-4d8d-8d8d-8d8d8d8d8d8d' // analista, designable
const ADMIN = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0' // admin_rrhh explícito de E1
const SUPER = 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0' // super admin sin fila explícita
const P1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'
const P2 = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2'
const P3 = 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
const NUEVO_CON_NOMBRE = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a' // E1, nuevo, ANA, involucra a COLAB1
const ATENDIDO_ANONIMO = '9b9b9b9b-9b9b-4b9b-8b9b-9b9b9b9b9b9b' // E1, en atención, anónimo, DANI
const ATENDIDO_CON_NOMBRE = '9c9c9c9c-9c9c-4c9c-8c9c-9c9c9c9c9c9c' // E1, en atención, ANA, DANI
const NUEVO_ANONIMO = '7b7b7b7b-7b7b-4b7b-8b7b-7b7b7b7b7b7b' // E1, nuevo, anónimo
const NUEVO_E2 = '7c7c7c7c-7c7c-4c7c-8c7c-7c7c7c7c7c7c' // E2, nuevo, anónimo
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

interface Persona { id: string; email: string; empresa: string; rol: string | null; superAdmin?: boolean; empresas?: string[] }
const PERSONAS: Persona[] = [
  { id: ANA, email: 'ana@mpl.hn', empresa: E1, rol: 'colaborador' },
  { id: COLAB1, email: 'colab1@mpl.hn', empresa: E1, rol: null },
  { id: JEFA, email: 'jefa@mpl.hn', empresa: E1, rol: 'analista_rrhh' },
  // Analistas con acceso a E1: no son admin_rrhh, así que nunca son respaldo.
  { id: RITA, email: 'rita@mpl.hn', empresa: E1, rol: 'analista_rrhh', empresas: [E1] },
  { id: ROSA, email: 'rosa@mpl.hn', empresa: E2, rol: 'analista_rrhh' },
  { id: DANI, email: 'dani@mpl.hn', empresa: E1, rol: 'analista_rrhh', empresas: [E1] },
  { id: ADMIN, email: 'admin@mpl.hn', empresa: E1, rol: 'admin_rrhh', empresas: [E1] },
  { id: SUPER, email: 'super@mpl.hn', empresa: E1, rol: null, superAdmin: true },
  { id: P1, email: 'p1@mpl.hn', empresa: E1, rol: null },
  { id: P2, email: 'p2@mpl.hn', empresa: E1, rol: null },
  { id: P3, email: 'p3@mpl.hn', empresa: E1, rol: null },
]
const p = (id: string) => PERSONAS.find(x => x.id === id)!

let casos: Record<string, unknown>[]
let designados: Record<string, unknown>[]
let receptores: Record<string, unknown>[]
let accesos: Record<string, unknown>[]

const caso = (id: string, o: { empresa?: string; estado?: string; reportado?: string | null } = {}) => ({
  id, empresa_id: o.empresa ?? E1, tipo: 'acoso', estado: o.estado ?? 'nuevo', creado_dia: '2026-10-20',
  actualizado_dia: '2026-10-20', reportado_por_employee_id: o.reportado ?? null,
  codigo_hash: o.reportado ? null : 'a'.repeat(64),
  descripcion: 'Pasó algo en la oficina que quiero contar.', fecha_hechos: null,
  resolucion: null, resuelto_dia: null, aviso_pendiente: false,
})
const tomados = (...ids: string[]) =>
  doble.rpcPorNombre.set('rrhh_casos_tomar_avisos', {
    data: ids.map(id => ({ id, empresa_id: (casos.find(c => c.id === id)?.empresa_id as string) ?? E1 })), error: null,
  })

function como(id: string) {
  const x = p(id)
  m.email = x.email
  m.employeeId = x.id
  m.portalUser = {
    email: x.email, active: true, is_super_admin: x.superAdmin === true,
    access: x.rol ? [{ portal_id: 'rrhh', role: x.rol }] : [],
  }
  m.rrhh = {
    email: x.email, perms: {}, alcance: { tipo: 'propio' }, ambito: ambitoUna(E1),
    empresas: [{ id: E1, nombre: 'MPL' }, { id: E2, nombre: 'AISA' }], puedeVerConsolidado: false,
  }
}
const declarado = (id: string, casoId: string) =>
  accesos.push({ id: `acc-${accesos.length}`, caso_id: casoId, actor_email: p(id).email, accion: 'no_involucrado', objetivo_employee_id: null })

const avisos = () => doble.de('rrhh_notificaciones', 'insert').map(a => a.payload as Record<string, unknown>)
const destinatarios = () => avisos().map(a => [a.empresa_id, a.destinatario_email])
const correr = async () => { for (const f of m.programados.splice(0)) await f() }

let consola: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  doble.reiniciar()
  m.programados = []
  m.revalidatePath.mockClear()
  m.enviar.mockReset().mockResolvedValue({ success: true })
  m.config = { apiKey: 'k', remitente: 'rrhh@mpl.hn' }
  m.empresas.mockReset().mockResolvedValue([{ id: E1, nombre: 'MPL' }, { id: E2, nombre: 'AISA' }])
  m.aristas = PERSONAS.map(x => ({ id: x.id, jefe_id: x.id === COLAB1 ? JEFA : null }))
  m.correos = new Map(PERSONAS.map(x => [x.email, x.id]))
  vi.stubEnv('NEXTAUTH_URL', 'https://portal.mpl.hn')
  vi.stubEnv('AUTH_SECRET', 'secreto-de-prueba')
  casos = [
    caso(NUEVO_CON_NOMBRE, { reportado: ANA }),
    caso(ATENDIDO_ANONIMO, { estado: 'en_atencion' }),
    caso(ATENDIDO_CON_NOMBRE, { estado: 'en_atencion', reportado: ANA }),
    caso(NUEVO_ANONIMO),
    caso(NUEVO_E2, { empresa: E2 }),
  ]
  designados = [
    { id: 'des-1', caso_id: ATENDIDO_ANONIMO, employee_id: DANI, quitado_dia: null },
    { id: 'des-2', caso_id: ATENDIDO_CON_NOMBRE, employee_id: DANI, quitado_dia: null },
  ]
  receptores = [
    { id: 'r1', empresa_id: E1, employee_id: RITA },
    { id: 'r2', empresa_id: E1, employee_id: JEFA },
    { id: 'r3', empresa_id: E2, employee_id: ROSA },
  ]
  accesos = []
  const lee = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })
  lee('rrhh_casos', casos)
  lee('rrhh_caso_designados', designados)
  lee('rrhh_caso_receptores', receptores)
  lee('rrhh_caso_accesos', accesos)
  lee('rrhh_caso_documentos', [])
  lee('rrhh_caso_mensajes', [])
  lee('rrhh_caso_involucrados', [{ id: 'i1', caso_id: NUEVO_CON_NOMBRE, employee_id: COLAB1, nombre_libre: null }])
  lee('employees', PERSONAS.map(x => ({
    id: x.id, email: x.email, empresa_id: x.empresa, first_name: 'N', last_name: 'A', status: 'active',
  })))
  lee('portal_users', PERSONAS.map(x => ({ id: `u-${x.id}`, email: x.email, active: true, is_super_admin: x.superAdmin === true })))
  lee('user_portal_access', PERSONAS.filter(x => x.rol).map((x, i) => ({ id: `upa-${i}`, user_id: `u-${x.id}`, portal_id: 'rrhh', role: x.rol })))
  lee('user_empresa_access', PERSONAS.flatMap(x => (x.empresas ?? []).map((e, i) => ({ id: `uea-${x.id}-${i}`, user_id: `u-${x.id}`, empresa_id: e }))))
  doble.rpcPorNombre.set('rrhh_fichas_de_empresa', { data: [], error: null })
  for (const n of ['rrhh_casos_por_codigo', 'rrhh_caso_mensajes_para_reportante', 'rrhh_caso_documentos_registrados']) {
    doble.rpcPorNombre.set(n, { data: [], error: null })
  }
  tomados()
  doble.rpcRespuesta = { data: 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2', error: null }
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  consola.mockRestore()
})

// ── El aviso ────────────────────────────────────────────────────────────────────
describe('avisarNovedadCaso', () => {
  it('el aviso no lleva el id del caso, nombres, tipo ni contenido', async () => {
    await avisarNovedadCaso(['analista@prueba.local'], E1)
    const filas = avisos()
    expect(filas).toHaveLength(1)
    const fila = filas[0]!
    expect(fila).toMatchObject({ tipo: 'caso_novedad', titulo: 'Tienes una novedad en un caso', href: '/portales/rrhh/casos' })
    expect(fila.referencia_id).not.toBe(NUEVO_CON_NOMBRE)
    expect(fila.referencia_id).toMatch(UUID_V4)
    // Solo estas columnas: nada más puede llevar el caso.
    expect(Object.keys(fila).sort()).toEqual(
      ['correo_estado', 'destinatario_email', 'empresa_id', 'href', 'referencia_id', 'tipo', 'titulo'])
    expect(fila).toMatchObject({ destinatario_email: 'analista@prueba.local', empresa_id: E1, correo_estado: 'pendiente' })
    // El correo: asunto fijo, sin la palabra "caso".
    expect(m.enviar).toHaveBeenCalledTimes(1)
    const correo = m.enviar.mock.calls[0]![0] as Record<string, string>
    expect(correo.to).toBe('analista@prueba.local')
    expect(correo.subject).toBe('Tienes una novedad en el portal de RRHH')
    expect(JSON.stringify(correo)).not.toMatch(/caso/i)
    expect(correo.text).toContain('https://portal.mpl.hn/portales/rrhh')
    // Y el estado del correo, sobre la fila del aviso.
    expect(doble.de('rrhh_notificaciones', 'update').map(a => a.payload)).toEqual([{ correo_estado: 'enviado', correo_error: '' }])
  })

  it('cada aviso lleva su propia referencia aleatoria y un destinatario repetido avisa una vez', async () => {
    await avisarNovedadCaso(['Rita@MPL.hn', 'rita@mpl.hn ', 'dani@mpl.hn', ''], E1)
    const filas = avisos()
    expect(filas.map(f => f.destinatario_email)).toEqual(['dani@mpl.hn', 'rita@mpl.hn'])
    expect(new Set(filas.map(f => f.referencia_id)).size).toBe(2)
    expect(m.enviar).toHaveBeenCalledTimes(2)
  })

  it('un correo que falla se registra solo con la etapa', async () => {
    m.enviar.mockResolvedValue({ error: 'Resend rechazó el envío: rita@mpl.hn no existe' })
    await expect(avisarNovedadCaso(['rita@mpl.hn'], E1)).resolves.toBeUndefined()
    expect(consola.mock.calls).toEqual([['[casos] falló: avisar']])
    const estado = doble.de('rrhh_notificaciones', 'update')[0]!.payload as Record<string, string>
    expect(estado.correo_estado).toBe('fallido')
    expect(estado.correo_error).not.toContain('rita')
  })

  it('un correo que lanza tampoco sale de la función: solo la etapa', async () => {
    m.enviar.mockRejectedValue(new Error('red caída al mandar a rita@mpl.hn'))
    await expect(avisarNovedadCaso(['rita@mpl.hn', 'dani@mpl.hn'], E1)).resolves.toBeUndefined()
    expect(consola.mock.calls).toEqual([['[casos] falló: avisar'], ['[casos] falló: avisar']])
    expect(avisos()).toHaveLength(2)
  })

  it('sin la fila no hay correo, y se registra solo la etapa', async () => {
    doble.escrituras.set('rrhh_notificaciones', { data: null, error: { message: 'Failing row contains (rita@mpl.hn, …)' } })
    await avisarNovedadCaso(['rita@mpl.hn'], E1)
    expect(m.enviar).not.toHaveBeenCalled()
    expect(consola.mock.calls).toEqual([['[casos] falló: avisar']])
  })

  it('si no se guarda el estado del correo, se registra solo la etapa', async () => {
    doble.escrituras.set('rrhh_notificaciones', { data: [{ id: 'nuevo' }], error: null })
    let n = 0
    const original = doble.escrituras.get.bind(doble.escrituras)
    const espia = vi.spyOn(doble.escrituras, 'get')
      .mockImplementation(t => (t === 'rrhh_notificaciones' && n++ > 0 ? { data: [], error: null } : original(t)))
    try {
      await avisarNovedadCaso(['rita@mpl.hn'], E1)
    } finally {
      espia.mockRestore()
    }
    expect(m.enviar).toHaveBeenCalledTimes(1)
    expect(consola.mock.calls).toEqual([['[casos] falló: avisar']])
  })

  it('con el correo sin configurar la campana igual se entera y la fila queda deshabilitada', async () => {
    m.config = { error: 'Falta configurar RESEND_API_KEY en el entorno' }
    await avisarNovedadCaso(['rita@mpl.hn'], E1)
    expect(avisos()).toHaveLength(1)
    expect(m.enviar).not.toHaveBeenCalled()
    expect(doble.de('rrhh_notificaciones', 'update')[0]!.payload).toMatchObject({ correo_estado: 'deshabilitado' })
    expect(consola).not.toHaveBeenCalled()
  })

  it('una empresa vacía no escribe nada y no lanza', async () => {
    await expect(avisarNovedadCaso(['rita@mpl.hn'], '')).resolves.toBeUndefined()
    expect(avisos()).toEqual([])
    expect(consola.mock.calls).toEqual([['[casos] falló: avisar']])
  })
})

// ── Lo de quien reporta espera la corrida ───────────────────────────────────────
describe('lo que origina quien reporta no avisa al momento', () => {
  const ENTRADA = {
    tipo: 'queja', descripcion: 'Pasó algo en la oficina que quiero contar.', fechaHechos: null,
    involucrados: [{ nombreLibre: 'Alguien de afuera' }], adjuntos: [],
  }

  it.each([['con nombre', false], ['anónimo', true]])('el caso nuevo no avisa al momento: espera la corrida diaria (%s)', async (_modo, anonimo) => {
    como(ANA)
    const r = await reportarCaso({ ...ENTRADA, anonimo })
    expect(r).toMatchObject({ ok: true })
    await correr()
    expect(avisos()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
    expect(doble.rpcs.map(x => x.nombre)).not.toContain('rrhh_casos_tomar_avisos')
  })

  it('la respuesta de quien reporta tampoco: espera la corrida diaria', async () => {
    como(ANA)
    expect(await responderMiCaso(ATENDIDO_CON_NOMBRE, 'Les cuento algo más de lo que pasó.')).toEqual({ ok: true })
    await correr()
    expect(avisos()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })
})

// ── Lo de RRHH, al momento ──────────────────────────────────────────────────────
describe('lo que origina RRHH avisa al momento', () => {
  it('designar avisa al designado al momento; escribirle a un anónimo no avisa a nadie', async () => {
    como(RITA)
    expect(await designarEnCaso(NUEVO_ANONIMO, DANI)).toEqual({ ok: true })
    expect(avisos()).toEqual([]) // va después de responder, con after()
    await correr()
    expect(destinatarios()).toEqual([[E1, 'dani@mpl.hn']])

    doble.anotaciones = []
    como(DANI)
    declarado(DANI, ATENDIDO_ANONIMO)
    expect(await escribirEnCaso(ATENDIDO_ANONIMO, 'a_quien_reporta', 'Te escribimos desde RRHH.')).toEqual({ ok: true })
    expect(m.programados).toEqual([])
    await correr()
    expect(avisos()).toEqual([])
  })

  it('escribirle a quien reportó con nombre lo avisa a él; una nota interna no avisa a nadie', async () => {
    como(DANI)
    declarado(DANI, ATENDIDO_CON_NOMBRE)
    expect(await escribirEnCaso(ATENDIDO_CON_NOMBRE, 'nota_interna', 'Una nota para el expediente.')).toEqual({ ok: true })
    await correr()
    expect(avisos()).toEqual([])
    expect(await escribirEnCaso(ATENDIDO_CON_NOMBRE, 'a_quien_reporta', 'Te escribimos desde RRHH.')).toEqual({ ok: true })
    await correr()
    expect(destinatarios()).toEqual([[E1, 'ana@mpl.hn']])
  })

  it('resolver con mensaje avisa a quien reportó con nombre; sin mensaje, a nadie; al anónimo, nunca', async () => {
    como(DANI)
    declarado(DANI, ATENDIDO_CON_NOMBRE)
    declarado(DANI, ATENDIDO_ANONIMO)
    expect(await resolverCaso(ATENDIDO_ANONIMO, 'Se habló con las partes.', 'Gracias por avisarnos.')).toEqual({ ok: true })
    await correr()
    expect(avisos()).toEqual([])
    expect(await resolverCaso(ATENDIDO_CON_NOMBRE, 'Se habló con las partes.', null)).toEqual({ ok: true })
    await correr()
    expect(avisos()).toEqual([])
    expect(await resolverCaso(ATENDIDO_CON_NOMBRE, 'Se habló con las partes.', 'Gracias por avisarnos.')).toEqual({ ok: true })
    await correr()
    expect(destinatarios()).toEqual([[E1, 'ana@mpl.hn']])
  })

  it('quien reportó y ya no tiene ficha activa no recibe aviso, y no falla nada', async () => {
    doble.lecturas.set('employees', {
      data: PERSONAS.filter(x => x.id !== ANA).map(x => ({ id: x.id, email: x.email, empresa_id: x.empresa, first_name: 'N', last_name: 'A', status: 'active' })),
      error: null,
    })
    como(DANI)
    declarado(DANI, ATENDIDO_CON_NOMBRE)
    expect(await escribirEnCaso(ATENDIDO_CON_NOMBRE, 'a_quien_reporta', 'Te escribimos desde RRHH.')).toEqual({ ok: true })
    await correr()
    expect(avisos()).toEqual([])
    expect(consola).not.toHaveBeenCalled()
  })

  it('quien reportó sin acceso a RRHH o con la ficha en otra empresa no recibe aviso', async () => {
    como(DANI)
    declarado(DANI, ATENDIDO_CON_NOMBRE)
    doble.lecturas.set('user_portal_access', {
      data: PERSONAS.filter(x => x.rol && x.id !== ANA).map((x, i) => ({ id: `upa-${i}`, user_id: `u-${x.id}`, portal_id: 'rrhh', role: x.rol })),
      error: null,
    })
    expect(await escribirEnCaso(ATENDIDO_CON_NOMBRE, 'a_quien_reporta', 'Te escribimos desde RRHH.')).toEqual({ ok: true })
    await correr()
    expect(avisos()).toEqual([])

    doble.lecturas.set('user_portal_access', {
      data: PERSONAS.filter(x => x.rol).map((x, i) => ({ id: `upa-${i}`, user_id: `u-${x.id}`, portal_id: 'rrhh', role: x.rol })),
      error: null,
    })
    doble.lecturas.set('employees', {
      data: PERSONAS.map(x => ({ id: x.id, email: x.email, empresa_id: x.id === ANA ? E2 : x.empresa, first_name: 'N', last_name: 'A', status: 'active' })),
      error: null,
    })
    expect(await escribirEnCaso(ATENDIDO_CON_NOMBRE, 'a_quien_reporta', 'Te escribimos desde RRHH.')).toEqual({ ok: true })
    await correr()
    expect(avisos()).toEqual([])
  })

  it('si no se puede leer el correo de quien reportó, el aviso falla solo con la etapa', async () => {
    como(DANI)
    declarado(DANI, ATENDIDO_CON_NOMBRE)
    expect(await escribirEnCaso(ATENDIDO_CON_NOMBRE, 'a_quien_reporta', 'Te escribimos desde RRHH.')).toEqual({ ok: true })
    doble.lecturas.set('employees', { data: null, error: { message: 'relation "employees" ana@mpl.hn' } })
    await correr()
    expect(avisos()).toEqual([])
    expect(consola.mock.calls).toEqual([['[casos] falló: avisar']])
  })
})

// ── La corrida diaria ───────────────────────────────────────────────────────────
describe('correrAvisosDeCasos', () => {
  it('la corrida avisa a receptores en los por designar y a designados en los atendidos', async () => {
    tomados(NUEVO_ANONIMO, ATENDIDO_ANONIMO, NUEVO_E2)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 3, avisos: 4 })
    // Por empresa y por correo, en orden: el orden de las filas no dice qué caso fue cuál.
    expect(destinatarios()).toEqual([
      [E1, 'dani@mpl.hn'], [E1, 'jefa@mpl.hn'], [E1, 'rita@mpl.hn'], [E2, 'rosa@mpl.hn'],
    ])
    for (const a of avisos()) expect(a).toMatchObject({ tipo: 'caso_novedad', titulo: 'Tienes una novedad en un caso' })
    expect(consola).not.toHaveBeenCalled()
  })

  it('una receptora en conflicto (jefatura de una involucrada) no recibe el aviso de ese caso', async () => {
    tomados(NUEVO_CON_NOMBRE)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 1, avisos: 1 })
    expect(destinatarios()).toEqual([[E1, 'rita@mpl.hn']])
  })

  it('sin receptores válidos el aviso va al respaldo, y no al super admin sin acceso explícito', async () => {
    receptores.splice(0, receptores.length, { id: 'r2', empresa_id: E1, employee_id: JEFA })
    tomados(NUEVO_CON_NOMBRE)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 1, avisos: 1 })
    expect(destinatarios()).toEqual([[E1, 'admin@mpl.hn']])
  })

  it('el respaldo es solo de sus empresas: un hueco en E2 no le llega al admin de E1', async () => {
    receptores.splice(0, receptores.length)
    tomados(NUEVO_E2)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 1, avisos: 0 })
    expect(avisos()).toEqual([])
  })

  it('el super admin CON fila explícita admin_rrhh sí es respaldo, de todas las empresas; un admin desactivado no', async () => {
    receptores.splice(0, receptores.length)
    doble.lecturas.set('user_portal_access', {
      data: [
        { id: 'upa-s', user_id: `u-${SUPER}`, portal_id: 'rrhh', role: 'admin_rrhh' },
        { id: 'upa-a', user_id: `u-${ADMIN}`, portal_id: 'rrhh', role: 'admin_rrhh' },
      ],
      error: null,
    })
    doble.lecturas.set('portal_users', {
      data: PERSONAS.map(x => ({ id: `u-${x.id}`, email: x.email, active: x.id !== ADMIN, is_super_admin: x.superAdmin === true })),
      error: null,
    })
    tomados(NUEVO_ANONIMO, NUEVO_E2)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 2, avisos: 2 })
    expect(destinatarios()).toEqual([[E1, 'super@mpl.hn'], [E2, 'super@mpl.hn']])
  })

  it('un respaldo sin ficha en el padrón no recibe el aviso (falla cerrado)', async () => {
    receptores.splice(0, receptores.length)
    m.correos.delete('admin@mpl.hn')
    tomados(NUEVO_ANONIMO)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 1, avisos: 0 })
  })

  it('dos casos para la misma persona: un solo aviso', async () => {
    receptores.splice(0, receptores.length, { id: 'r1', empresa_id: E1, employee_id: RITA })
    tomados(NUEVO_ANONIMO, NUEVO_CON_NOMBRE)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 2, avisos: 1 })
    expect(destinatarios()).toEqual([[E1, 'rita@mpl.hn']])
    expect(m.enviar).toHaveBeenCalledTimes(1)
  })

  it('sin avisos pendientes no escribe ni manda nada', async () => {
    expect(await correrAvisosDeCasos()).toEqual({ casos: 0, avisos: 0 })
    expect(avisos()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('lee todo ANTES de tomar los avisos: si la lectura falla, no se toman y quedan para mañana', async () => {
    tomados(NUEVO_ANONIMO)
    doble.lecturas.set('rrhh_caso_receptores', { data: null, error: { message: 'Failing row contains (rita@mpl.hn)' } })
    await expect(correrAvisosDeCasos()).rejects.toThrow('Los avisos de casos fallaron')
    expect(doble.rpcs.map(r => r.nombre)).not.toContain('rrhh_casos_tomar_avisos')
    expect(consola.mock.calls).toEqual([['[casos] falló: corrida']])
    expect(avisos()).toEqual([])
  })

  it('si tomar los avisos falla, lanza un error genérico y no avisa', async () => {
    doble.rpcPorNombre.set('rrhh_casos_tomar_avisos', { data: null, error: { message: 'permission denied' } })
    await expect(correrAvisosDeCasos()).rejects.toThrow(/^Los avisos de casos fallaron$/)
    expect(consola.mock.calls).toEqual([['[casos] falló: corrida']])
    expect(avisos()).toEqual([])
  })

  it('un caso tomado que no estaba en la lectura (llegó en medio) se vuelve a leer y se avisa', async () => {
    doble.colas.set('rrhh_casos', [{ data: casos.filter(c => c.id !== NUEVO_ANONIMO), error: null }])
    tomados(NUEVO_ANONIMO)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 1, avisos: 2 })
    expect(destinatarios()).toEqual([[E1, 'jefa@mpl.hn'], [E1, 'rita@mpl.hn']])
  })

  it('un tomado que no es de la empresa leída o es de una empresa inactiva no se avisa', async () => {
    doble.rpcPorNombre.set('rrhh_casos_tomar_avisos', {
      data: [{ id: NUEVO_ANONIMO, empresa_id: E2 }, { id: NUEVO_E2, empresa_id: E2 }], error: null,
    })
    m.empresas.mockResolvedValue([{ id: E1, nombre: 'MPL' }])
    expect(await correrAvisosDeCasos()).toEqual({ casos: 2, avisos: 0 })
    expect(avisos()).toEqual([])
  })

  it('una fila tomada sin forma de caso no se cuenta ni se avisa', async () => {
    doble.rpcPorNombre.set('rrhh_casos_tomar_avisos', {
      data: [{ id: 'no-es-uuid', empresa_id: E1 }, { id: NUEVO_ANONIMO, empresa_id: null }, { id: NUEVO_E2, empresa_id: E2 }], error: null,
    })
    expect(await correrAvisosDeCasos()).toEqual({ casos: 1, avisos: 1 })
    expect(destinatarios()).toEqual([[E2, 'rosa@mpl.hn']])
  })

  it('un correo que falla en la corrida no corta a los demás', async () => {
    m.enviar.mockResolvedValueOnce({ error: 'x' })
    tomados(NUEVO_ANONIMO, NUEVO_E2)
    expect(await correrAvisosDeCasos()).toEqual({ casos: 2, avisos: 3 })
    expect(m.enviar).toHaveBeenCalledTimes(3)
    expect(consola.mock.calls).toEqual([['[casos] falló: avisar']])
  })
})

