import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ambitoUna } from '@/lib/empresas/ambito'
import { almacen, doble } from '../tramites/doble-supabase'

/**
 * La atención de un caso (Review Focus 2, 3 y 4): quién ve la bandeja, quién abre, quién designa y
 * quién escribe. La visibilidad es por caso: sin relación, todo da `CASO_NO_EXISTE` y nada se escribe.
 */

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  falloGuard: null as Error | null,
  email: '',
  employeeId: null as string | null,
  portalUser: null as unknown,
  aristas: [] as { id: string; jefe_id: string | null }[],
  /** Respuestas sucesivas de getAristasMando antes de caer a `aristas`. */
  colaAristas: [] as { id: string; jefe_id: string | null }[][],
  revalidatePath: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/auth', () => ({ auth: async () => null }))
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => {
    if (m.falloGuard) throw m.falloGuard
    return {
      email: m.email, perms: {}, alcance: { tipo: 'propio' },
      empresas: [{ id: E1, nombre: 'MPL' }, { id: E2, nombre: 'AISA' }], puedeVerConsolidado: false,
    }
  },
  miColaboradorId: async () => m.employeeId,
  getAristasMando: async () => m.colaAristas.shift() ?? m.aristas,
}))
vi.mock('@/lib/portal-admin/queries', () => ({ getPortalUserByEmail: async () => m.portalUser }))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
// Los avisos al momento van con after(): aquí no se ejecutan (los prueba avisos-casos-server.test.ts).
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-21' }))

const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'
const E3 = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3' // fuera del ámbito de todos

const {
  abrirParaRecibir, archivarCaso, crearUrlDocumentoCaso, declararEnCaso, descargarDocumentoCaso, designarEnCaso,
  escribirEnCaso, opcionesDeDesignacion, quitarDesignadoDeCaso, registrarDocumentoCaso, resolverCaso,
} = await import('./atencion-actions')
const { getBandeja, getCandidatosDesignables, getVistaAtencion, leerCasos, yaDeclaro } = await import('./casos-server')
const { descartarAdjuntos, registrarAdjuntos } = await import('./adjuntos-server')
const { requireCasos } = await import('./guard-casos')

// ── El mundo de prueba ──────────────────────────────────────────────────────────
const ANA = '11111111-1111-4111-8111-111111111111' // reportó C1 con nombre
const COLAB1 = '22222222-2222-4222-8222-222222222222' // involucrada en C1 (y analista)
const JEFA = '33333333-3333-4333-8333-333333333333' // jefatura de COLAB1 (y analista)
const RITA = '55555555-5555-4555-8555-555555555555' // receptora de E1 (y analista)
const ROSA = '66666666-6666-4666-8666-666666666666' // receptora de E2
const DANI = '8d8d8d8d-8d8d-4d8d-8d8d-8d8d8d8d8d8d' // designado de C2 (analista)
const ADMIN = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0' // admin_rrhh explícito
const ANALISTA = 'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0'
const AUDITOR = 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0'
const JEFATURA = 'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0' // rol jefatura en el portal
const SUPER = 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0' // super admin, sin fila explícita
const FUERA = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1' // ficha en E3
const C1 = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a' // E1, nuevo, con nombre (ANA), sin designados
const C2 = '9b9b9b9b-9b9b-4b9b-8b9b-9b9b9b9b9b9b' // E1, en atención, anónimo, designado DANI
const C_OTRA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' // E3
const INEXISTENTE = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const DOC = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1'
const PATH_DOC = 'casos/b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'
const PATH_UUID = /^casos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const CASO_NO_EXISTE = { ok: false, error: 'Ese caso no existe' }
const SIN_DECLARAR = { ok: false, error: 'Primero confirma que no estás involucrado/a en este caso' }
const NO_DESIGNABLE = { ok: false, error: 'Esa persona no puede atender este caso' }
const NO_DESIGNADA = { ok: false, error: 'Esa persona no está designada en este caso' }
const CERRADO = { ok: false, error: 'Este caso ya está cerrado' }
const SOLO_RESUELTO = { ok: false, error: 'Solo se puede archivar un caso resuelto' }
const SOLO_EN_ATENCION = { ok: false, error: 'Solo se puede resolver un caso en atención' }
const TIPO_INVALIDO = { ok: false, error: 'Ese tipo de mensaje no es válido' }
const DOC_NO_EXISTE = { ok: false, error: 'Ese documento no existe' }
const DOC_NO_GUARDADO = { ok: false, error: 'No se pudo guardar el archivo, inténtalo de nuevo' }
const ERROR_ATENDER = { ok: false, error: 'No se pudo completar la acción en el caso, inténtalo de nuevo' }

interface Persona { id: string; email: string; nombre: string; apellido: string; empresa: string; rol: string | null; superAdmin?: boolean }
const PERSONAS: Persona[] = [
  { id: ANA, email: 'ana@mpl.hn', nombre: 'Ana', apellido: 'Reyes', empresa: E1, rol: null },
  { id: COLAB1, email: 'colab1@mpl.hn', nombre: 'Colab', apellido: 'Uno', empresa: E1, rol: 'analista_rrhh' },
  { id: JEFA, email: 'jefa@mpl.hn', nombre: 'Jefa', apellido: 'Mando', empresa: E1, rol: 'analista_rrhh' },
  { id: RITA, email: 'rita@mpl.hn', nombre: 'Rita', apellido: 'Receptora', empresa: E1, rol: 'analista_rrhh' },
  { id: ROSA, email: 'rosa@mpl.hn', nombre: 'Rosa', apellido: 'Paz', empresa: E2, rol: 'analista_rrhh' },
  { id: DANI, email: 'dani@mpl.hn', nombre: 'Dani', apellido: 'Designado', empresa: E1, rol: 'analista_rrhh' },
  { id: ADMIN, email: 'admin@mpl.hn', nombre: 'Adela', apellido: 'Admin', empresa: E1, rol: 'admin_rrhh' },
  { id: ANALISTA, email: 'analista@mpl.hn', nombre: 'Bruno', apellido: 'Analista', empresa: E1, rol: 'analista_rrhh' },
  { id: AUDITOR, email: 'auditor@mpl.hn', nombre: 'Ciro', apellido: 'Auditor', empresa: E1, rol: 'auditor' },
  { id: JEFATURA, email: 'jefatura@mpl.hn', nombre: 'Delia', apellido: 'Jefatura', empresa: E1, rol: 'jefatura' },
  { id: SUPER, email: 'super@mpl.hn', nombre: 'Sara', apellido: 'Super', empresa: E1, rol: null, superAdmin: true },
]
const p = (id: string) => PERSONAS.find(x => x.id === id)!

/** Las tablas que una prueba puede ir cambiando (el doble devuelve estas mismas listas). */
let casos: Record<string, unknown>[]
let accesos: Record<string, unknown>[]
let designados: Record<string, unknown>[]
let receptores: Record<string, unknown>[]
let documentos: Record<string, unknown>[]
let mensajes: Record<string, unknown>[]

const caso = (id: string, o: { empresa?: string; estado?: string; reportado?: string | null; dia?: string } = {}) => ({
  id, empresa_id: o.empresa ?? E1, tipo: 'queja', estado: o.estado ?? 'nuevo', creado_dia: o.dia ?? '2026-10-20',
  actualizado_dia: '2026-10-20', reportado_por_employee_id: o.reportado ?? null,
  codigo_hash: o.reportado ? null : 'a'.repeat(64),
  descripcion: 'Pasó algo en la oficina que quiero contar.', fecha_hechos: '2026-10-18',
  resolucion: null, resuelto_dia: null, aviso_pendiente: false,
})

/** Como si la sesión fuera esa persona (la puerta real: requireCasos). */
function como(id: string) {
  const x = p(id)
  m.email = x.email
  m.employeeId = x.id
  m.portalUser = {
    email: x.email, active: true, is_super_admin: x.superAdmin === true,
    access: x.rol ? [{ portal_id: 'rrhh', role: x.rol }] : [],
  }
}
/** Lo que el doble no hace solo: un INSERT en el rastro pasa a leerse en la siguiente consulta. */
const declarado = (id: string, casoId: string) =>
  accesos.push({ id: `acc-${accesos.length}`, caso_id: casoId, actor_email: p(id).email, accion: 'no_involucrado', objetivo_employee_id: null })
const accionesDelRastro = () => doble.de('rrhh_caso_accesos', 'insert').map(a => a.payload)
const subido = (path: string, bytes = 10, tipo = 'application/pdf') => {
  almacen.subidas.push({ bucket: 'rrhh-documentos', path, bytes: new Uint8Array(bytes), tamano: bytes, contentType: tipo, upsert: undefined })
}

let consola: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  doble.reiniciar()
  almacen.reiniciar()
  m.revalidatePath.mockClear()
  m.falloGuard = null
  m.colaAristas = []
  m.aristas = PERSONAS.map(x => ({ id: x.id, jefe_id: x.id === COLAB1 ? JEFA : null }))
  casos = [caso(C1, { reportado: ANA }), caso(C2, { estado: 'en_atencion', dia: '2026-10-19' }), caso(C_OTRA, { empresa: E3 })]
  accesos = []
  designados = [{ id: 'des-1', caso_id: C2, employee_id: DANI, quitado_dia: null }]
  receptores = [{ id: 'r1', empresa_id: E1, employee_id: RITA }, { id: 'r2', empresa_id: E2, employee_id: ROSA }]
  documentos = []
  mensajes = []
  const lee = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })
  lee('rrhh_casos', casos)
  lee('rrhh_caso_accesos', accesos)
  lee('rrhh_caso_designados', designados)
  lee('rrhh_caso_receptores', receptores)
  lee('rrhh_caso_documentos', documentos)
  // I2: los paths ya registrados se preguntan por rpc; el doble devuelve las mismas filas (el código filtra).
  doble.rpcPorNombre.set('rrhh_caso_documentos_registrados', { data: documentos, error: null })
  lee('rrhh_caso_mensajes', mensajes)
  lee('rrhh_caso_involucrados', [
    { id: 'i1', caso_id: C1, employee_id: COLAB1, nombre_libre: null },
    { id: 'i2', caso_id: C1, employee_id: null, nombre_libre: 'Alguien de afuera' },
    { id: 'i3', caso_id: C1, employee_id: FUERA, nombre_libre: null },
    { id: 'i4', caso_id: C_OTRA, employee_id: ROSA, nombre_libre: null },
  ])
  lee('employees', [
    ...PERSONAS.map(x => ({
      id: x.id, email: x.email, empresa_id: x.empresa, first_name: x.nombre, last_name: x.apellido, status: 'active',
    })),
    // Involucrada en C1 con su ficha en una empresa fuera del ámbito: su nombre no se lee.
    { id: FUERA, email: 'fuera@otra.hn', empresa_id: E3, first_name: 'Fulana', last_name: 'Fuera', status: 'active' },
  ])
  lee('portal_users', PERSONAS.map(x => ({ id: `u-${x.id}`, email: x.email, active: true, is_super_admin: x.superAdmin === true })))
  lee('user_portal_access', PERSONAS.filter(x => x.rol).map((x, i) => ({ id: `upa-${i}`, user_id: `u-${x.id}`, portal_id: 'rrhh', role: x.rol })))
  doble.rpcRespuesta = { data: 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2', error: null }
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consola.mockRestore())

const ADJUNTO = { path: PATH_DOC, nombre: 'acta.pdf', tipoMime: 'application/pdf', bytes: 10 }
const ACCIONES: [string, () => Promise<unknown>][] = [
  ['declararEnCaso', () => declararEnCaso(C1, false)],
  ['declararEnCaso (involucrado)', () => declararEnCaso(C2, true)],
  ['abrirParaRecibir', () => abrirParaRecibir(C1)],
  ['opcionesDeDesignacion', () => opcionesDeDesignacion(C1)],
  ['designarEnCaso', () => designarEnCaso(C1, ADMIN)],
  ['quitarDesignadoDeCaso', () => quitarDesignadoDeCaso(C2, DANI)],
  ['escribirEnCaso', () => escribirEnCaso(C2, 'nota_interna', 'Una nota')],
  ['resolverCaso', () => resolverCaso(C2, 'Se habló con las partes', 'Gracias')],
  ['archivarCaso', () => archivarCaso(C2)],
  ['crearUrlDocumentoCaso', () => crearUrlDocumentoCaso(C2, 'acta.pdf', 'application/pdf', 10)],
  ['registrarDocumentoCaso', () => registrarDocumentoCaso(C2, ADJUNTO)],
  ['descargarDocumentoCaso', () => descargarDocumentoCaso(C2, DOC)],
]
const sinEfectos = () => {
  expect(doble.escriturasHechas()).toEqual([])
  expect(doble.rpcs).toEqual([])
  expect(almacen.firmadas).toEqual([])
  expect(almacen.urlsDeSubida).toEqual([])
  expect(almacen.borrados).toEqual([])
  expect(m.revalidatePath).not.toHaveBeenCalled()
}

// ── Sin relación, nada ──────────────────────────────────────────────────────────
describe('quien no tiene relación con el caso', () => {
  it.each([['admin_rrhh', ADMIN], ['analista_rrhh', ANALISTA], ['auditor', AUDITOR], ['jefatura', JEFATURA]])(
    '%s sin designación no ve ni la lista',
    async (_rol, id) => {
      como(id)
      expect(await getBandeja(await requireCasos())).toEqual([])
    },
  )

  it.each(ACCIONES)('%s de alguien sin relación da CASO_NO_EXISTE y no escribe nada', async (_nombre, accion) => {
    como(ANALISTA)
    declarado(ANALISTA, C1)
    declarado(ANALISTA, C2)
    subido(PATH_DOC)
    expect(await accion()).toEqual(CASO_NO_EXISTE)
    sinEfectos()
  })

  it.each([['inexistente', INEXISTENTE], ['de otra empresa', C_OTRA], ['un id inválido', 'no-es-uuid']])(
    'un caso %s da el mismo CASO_NO_EXISTE, también al designado de otro caso',
    async (_que, id) => {
      como(DANI)
      expect(await declararEnCaso(id, false)).toEqual(CASO_NO_EXISTE)
      expect(await escribirEnCaso(id, 'nota_interna', 'Hola')).toEqual(CASO_NO_EXISTE)
      expect(await descargarDocumentoCaso(id, DOC)).toEqual(CASO_NO_EXISTE)
      sinEfectos()
    },
  )

  it('el super admin sin acceso explícito no es respaldo ni en un hueco', async () => {
    receptores.length = 0 // C1 queda en hueco: sin receptores y sin designados
    como(SUPER)
    const ctx = await requireCasos()
    expect(ctx.adminRrhhExplicito).toBe(false)
    expect(await getBandeja(ctx)).toEqual([])
    expect(await designarEnCaso(C1, ANALISTA)).toEqual(CASO_NO_EXISTE)
    sinEfectos()
  })

  it('una sesión sin acceso a RRHH se traduce y no lee casos', async () => {
    como(ANALISTA)
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'x')
    expect(await designarEnCaso(C1, ADMIN)).toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    expect(doble.de('rrhh_casos')).toEqual([])
  })
})

// ── El hueco ────────────────────────────────────────────────────────────────────
describe('el respaldo', () => {
  it('el admin_rrhh explícito ve en un hueco la fila mínima y designa, pero no abre ni descarga', async () => {
    receptores.length = 0
    como(ADMIN)
    const bandeja = await getBandeja(await requireCasos())
    expect(bandeja).toHaveLength(1)
    expect(bandeja[0]).toMatchObject({ id: C1, relacion: 'respaldo' })
    declarado(ADMIN, C1)
    documentos.push({ id: DOC, caso_id: C1, storage_path: PATH_DOC, nombre: 'acta.pdf', creado_dia: '2026-10-20', subido_por: 'quien_reporta' })
    expect(await abrirParaRecibir(C1)).toEqual(CASO_NO_EXISTE)
    expect(await descargarDocumentoCaso(C1, DOC)).toEqual(CASO_NO_EXISTE)
    expect(await escribirEnCaso(C1, 'nota_interna', 'Hola')).toEqual(CASO_NO_EXISTE)
    sinEfectos()
    expect(await designarEnCaso(C1, ANALISTA)).toEqual({ ok: true })
    expect(accionesDelRastro()).toEqual([
      { caso_id: C1, actor_email: 'admin@mpl.hn', accion: 'designar', objetivo_employee_id: ANALISTA },
      { caso_id: C1, actor_email: 'admin@mpl.hn', accion: 'cambiar_estado', objetivo_employee_id: null },
    ])
  })

  it('con receptores válidos el admin_rrhh explícito no es respaldo', async () => {
    como(ADMIN)
    expect(await designarEnCaso(C1, ANALISTA)).toEqual(CASO_NO_EXISTE)
    sinEfectos()
  })
})

// ── Declarar ────────────────────────────────────────────────────────────────────
describe('la declaración (Ruling 8)', () => {
  it('abrir sin declarar se rechaza; declarar "no" y abrir registra no_involucrado y abrir', async () => {
    como(RITA)
    expect(await yaDeclaro(C1, 'rita@mpl.hn')).toBe(false)
    expect(await abrirParaRecibir(C1)).toEqual(SIN_DECLARAR)
    expect(doble.escriturasHechas()).toEqual([])

    expect(await declararEnCaso(C1, false)).toEqual({ ok: true, excusado: false })
    expect(accionesDelRastro()).toEqual([
      { caso_id: C1, actor_email: 'rita@mpl.hn', accion: 'no_involucrado', objetivo_employee_id: null },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/casos')
    accesos.push(...accionesDelRastro() as Record<string, unknown>[])
    expect(await yaDeclaro(C1, 'Rita@MPL.hn ')).toBe(true)

    const r = await abrirParaRecibir(C1)
    expect(r).toMatchObject({ ok: true, vista: { id: C1 } })
    expect(accionesDelRastro().map(a => (a as { accion: string }).accion)).toEqual(['no_involucrado', 'abrir'])
    // La declaración se busca por caso, por correo y por acción.
    expect(doble.de('rrhh_caso_accesos', 'select').some(a => [
      `in:caso_id=[${C1}]`, 'eq:actor_email=rita@mpl.hn', 'eq:accion=no_involucrado',
    ].every(f => a.filtros.includes(f)))).toBe(true)
  })

  it('la declaración es por caso y por persona: la de otro caso u otra persona no cuenta', async () => {
    como(RITA)
    accesos.push({ id: 'a1', caso_id: C2, actor_email: 'rita@mpl.hn', accion: 'no_involucrado' })
    accesos.push({ id: 'a2', caso_id: C1, actor_email: 'dani@mpl.hn', accion: 'no_involucrado' })
    accesos.push({ id: 'a3', caso_id: C1, actor_email: 'rita@mpl.hn', accion: 'abrir' })
    expect(await yaDeclaro(C1, 'rita@mpl.hn')).toBe(false)
    expect(await abrirParaRecibir(C1)).toEqual(SIN_DECLARAR)
  })

  it('declarar "no" dos veces no deja dos filas', async () => {
    como(RITA)
    declarado(RITA, C1)
    expect(await declararEnCaso(C1, false)).toEqual({ ok: true, excusado: false })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('quien se excusa deja de ver el caso y lo quitan si estaba designado', async () => {
    como(DANI)
    declarado(DANI, C2)
    expect(await declararEnCaso(C2, true)).toEqual({ ok: true, excusado: true })
    const escrituras = doble.escriturasHechas()
    // Primero el rastro (lo que lo deja fuera del caso) y después la designación.
    expect(escrituras.map(a => `${a.tabla}:${a.op}`)).toEqual(['rrhh_caso_accesos:insert', 'rrhh_caso_designados:update'])
    expect(escrituras[0]!.payload).toEqual({ caso_id: C2, actor_email: 'dani@mpl.hn', accion: 'excusarse', objetivo_employee_id: null })
    expect(escrituras[1]!.payload).toEqual({ quitado_dia: '2026-10-21', quitado_por_email: 'dani@mpl.hn' })
    expect(escrituras[1]!.filtros).toEqual(expect.arrayContaining([`eq:caso_id=${C2}`, `eq:employee_id=${DANI}`, 'is:quitado_dia=null']))

    accesos.push(escrituras[0]!.payload as Record<string, unknown>)
    const ctx = await requireCasos()
    expect(await getBandeja(ctx)).toEqual([])
    expect(await getVistaAtencion(ctx, C2)).toBeNull()
    expect(await escribirEnCaso(C2, 'nota_interna', 'Hola')).toEqual(CASO_NO_EXISTE)
  })

  it('un excusado cuya designación sigue vigente no aparece como designado', async () => {
    // DANI se excusó pero el quitado no llegó a escribirse; ANALISTA también está designado.
    accesos.push({ id: 'ax', caso_id: C2, actor_email: 'dani@mpl.hn', accion: 'excusarse' })
    designados.push({ id: 'des-2', caso_id: C2, employee_id: ANALISTA, quitado_dia: null })
    como(RITA)
    expect((await getBandeja(await requireCasos())).find(f => f.id === C2))
      .toMatchObject({ relacion: 'gestor', designados: [{ employeeId: ANALISTA, nombre: 'Bruno Analista' }] })
    como(ANALISTA)
    declarado(ANALISTA, C2)
    expect(await getVistaAtencion(await requireCasos(), C2))
      .toMatchObject({ designados: [{ employeeId: ANALISTA, nombre: 'Bruno Analista' }] })
  })

  it('declarar exige un sí o un no de verdad: otra cosa no escribe', async () => {
    como(RITA)
    for (const v of ['true', 1, undefined, null]) {
      expect(await declararEnCaso(C1, v as never)).toEqual({ ok: false, error: 'Los datos enviados no son válidos' })
    }
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un receptor que se excusa no toca designados', async () => {
    como(RITA)
    expect(await declararEnCaso(C1, true)).toEqual({ ok: true, excusado: true })
    expect(doble.escriturasHechas().map(a => `${a.tabla}:${a.op}`)).toEqual(['rrhh_caso_accesos:insert'])
    expect(accionesDelRastro()[0]).toMatchObject({ accion: 'excusarse' })
  })

  it('si no se puede quitar la designación del excusado: error genérico y solo la etapa', async () => {
    como(DANI)
    doble.escrituras.set('rrhh_caso_designados', { data: [], error: null })
    expect(await declararEnCaso(C2, true)).toEqual(ERROR_ATENDER)
    expect(consola.mock.calls).toEqual([['[casos] falló: atender']])
  })

  it('si el rastro no se guarda, no se da por declarado', async () => {
    como(RITA)
    doble.escrituras.set('rrhh_caso_accesos', { data: null, error: { message: 'Failing row contains (rita@mpl.hn)' } })
    expect(await declararEnCaso(C1, false)).toEqual(ERROR_ATENDER)
    expect(JSON.stringify(consola.mock.calls)).not.toContain('rita')
  })
})

// ── Recepción ───────────────────────────────────────────────────────────────────
describe('la recepción', () => {
  it('la vista de recepción no dice quién reportó', async () => {
    como(RITA)
    declarado(RITA, C1)
    documentos.push(
      { id: 'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2', caso_id: C1, storage_path: PATH_DOC, nombre: 'b.pdf', creado_dia: '2026-10-20', subido_por: 'quien_reporta' },
      { id: DOC, caso_id: C1, storage_path: PATH_DOC, nombre: 'a.pdf', creado_dia: '2026-10-20', subido_por: 'quien_reporta' },
      { id: 'd3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3', caso_id: C2, storage_path: PATH_DOC, nombre: 'ajeno.pdf', creado_dia: '2026-10-19', subido_por: 'quien_reporta' },
    )
    const r = await abrirParaRecibir(C1)
    if (!r.ok) throw new Error(r.error)
    expect(Object.keys(r.vista).sort()).toEqual(
      ['conNombre', 'descripcion', 'documentos', 'fechaHechos', 'id', 'involucrados', 'semana', 'tipo'],
    )
    expect(r.vista).toEqual({
      id: C1, tipo: 'queja', semana: '2026-10-19', conNombre: true, fechaHechos: '2026-10-18',
      descripcion: 'Pasó algo en la oficina que quiero contar.',
      involucrados: ['Colab Uno', 'Alguien de afuera', 'Persona que ya no está en el padrón'],
      documentos: [{ id: DOC, nombre: 'a.pdf' }, { id: 'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2', nombre: 'b.pdf' }],
    })
    expect(JSON.stringify(r)).not.toContain(ANA)
    expect(JSON.stringify(r)).not.toContain('Ana')
    // El contenido se lee DESPUÉS de dejar el rastro, y sin quién reportó ni el código.
    const lecturaContenido = doble.de('rrhh_casos', 'select').at(-1)!
    expect(lecturaContenido.columnas).toContain('descripcion')
    for (const c of ['reportado_por', 'codigo_hash', 'resolucion']) expect(lecturaContenido.columnas).not.toContain(c)
    const i = doble.anotaciones.indexOf(lecturaContenido)
    expect(doble.anotaciones.findIndex(a => a.tabla === 'rrhh_caso_accesos' && a.op === 'insert')).toBeLessThan(i)
  })

  it('si el rastro de abrir no se guarda, no se devuelve el contenido', async () => {
    como(RITA)
    declarado(RITA, C1)
    doble.escrituras.set('rrhh_caso_accesos', { data: null, error: { message: 'x' } })
    expect(await abrirParaRecibir(C1)).toEqual(ERROR_ATENDER)
    expect(doble.de('rrhh_casos', 'select').some(a => a.columnas.includes('descripcion'))).toBe(false)
  })

  it('el receptor de un caso ya designado lo gestiona pero no lo abre', async () => {
    como(RITA)
    declarado(RITA, C2)
    const fila = (await getBandeja(await requireCasos())).find(f => f.id === C2)
    expect(fila).toMatchObject({ relacion: 'gestor', designados: [{ employeeId: DANI, nombre: 'Dani Designado' }] })
    documentos.push({ id: DOC, caso_id: C2, storage_path: PATH_DOC, nombre: 'acta.pdf', creado_dia: '2026-10-20', subido_por: 'quien_reporta' })
    expect(await abrirParaRecibir(C2)).toEqual(CASO_NO_EXISTE)
    expect(await descargarDocumentoCaso(C2, DOC)).toEqual(CASO_NO_EXISTE)
    expect(await escribirEnCaso(C2, 'nota_interna', 'Hola')).toEqual(CASO_NO_EXISTE)
    expect(doble.escriturasHechas()).toEqual([])

    expect(await quitarDesignadoDeCaso(C2, DANI)).toEqual({ ok: true })
    const quitar = doble.de('rrhh_caso_designados', 'update')
    expect(quitar).toHaveLength(1)
    expect(quitar[0]!.payload).toEqual({ quitado_dia: '2026-10-21', quitado_por_email: 'rita@mpl.hn' })
    expect(quitar[0]!.filtros).toEqual(expect.arrayContaining([`eq:caso_id=${C2}`, `eq:employee_id=${DANI}`, 'is:quitado_dia=null']))
    expect(accionesDelRastro()).toEqual([
      { caso_id: C2, actor_email: 'rita@mpl.hn', accion: 'quitar_designado', objetivo_employee_id: DANI },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/casos')
  })

  it('quitar a quien no está designado se rechaza sin escribir; si la base no lo quita, error genérico', async () => {
    como(RITA)
    expect(await quitarDesignadoDeCaso(C2, ANALISTA)).toEqual(NO_DESIGNADA)
    expect(await quitarDesignadoDeCaso(C2, 'no-es-uuid')).toEqual(NO_DESIGNADA)
    expect(doble.escriturasHechas()).toEqual([])
    doble.escrituras.set('rrhh_caso_designados', { data: [], error: null })
    expect(await quitarDesignadoDeCaso(C2, DANI)).toEqual(ERROR_ATENDER)
    expect(accionesDelRastro()).toEqual([])
  })
})

// ── Designar ────────────────────────────────────────────────────────────────────
describe('designar', () => {
  it('los candidatos: con ficha activa en la empresa, receptores o con rol explícito, sin conflicto ni ya designados', async () => {
    como(RITA)
    const r = await opcionesDeDesignacion(C1)
    if (!r.ok) throw new Error(r.error)
    expect(r.candidatos).toEqual([
      { employeeId: ADMIN, nombre: 'Adela Admin' },
      { employeeId: ANALISTA, nombre: 'Bruno Analista' },
      { employeeId: DANI, nombre: 'Dani Designado' },
    ])
    expect(doble.escriturasHechas()).toEqual([])
    // En C2 ya está DANI.
    const r2 = await opcionesDeDesignacion(C2)
    if (!r2.ok) throw new Error(r2.error)
    expect(r2.candidatos.map(c => c.employeeId)).not.toContain(DANI)
    expect(r2.candidatos.map(c => c.employeeId)).toContain(JEFA) // en C2 no hay involucrados
  })

  it('un usuario del portal inactivo, una ficha inactiva o de otra empresa no son candidatos', async () => {
    como(RITA)
    doble.lecturas.set('portal_users', { data: PERSONAS.map(x => ({ id: `u-${x.id}`, email: x.email, active: x.id !== ADMIN, is_super_admin: false })), error: null })
    doble.lecturas.set('employees', { data: PERSONAS.map(x => ({
      id: x.id, email: x.email, empresa_id: x.id === DANI ? E2 : x.empresa, first_name: x.nombre, last_name: x.apellido,
      status: x.id === ANALISTA ? 'inactive' : 'active',
    })), error: null })
    const r = await opcionesDeDesignacion(C1)
    if (!r.ok) throw new Error(r.error)
    // Los tres candidatos de siempre (ADMIN, ANALISTA, DANI) quedan fuera; RITA nunca: es quien designa.
    expect(r.candidatos).toEqual([])
  })

  it('el rol explícito tiene que ser de RRHH, y de admin o analista', async () => {
    como(RITA)
    doble.lecturas.set('user_portal_access', { data: [
      { id: 'x1', user_id: `u-${ANALISTA}`, portal_id: 'it-manager', role: 'analista_rrhh' },
      { id: 'x2', user_id: `u-${ADMIN}`, portal_id: 'rrhh', role: 'auditor' },
      { id: 'x3', user_id: `u-${RITA}`, portal_id: 'rrhh', role: 'analista_rrhh' },
      { id: 'x4', user_id: `u-${DANI}`, portal_id: 'rrhh', role: 'admin_rrhh' },
    ], error: null })
    const r = await opcionesDeDesignacion(C1)
    if (!r.ok) throw new Error(r.error)
    expect(r.candidatos.map(c => c.employeeId)).toEqual([DANI])
    expect(doble.de('user_portal_access', 'select').some(a =>
      a.filtros.includes('eq:portal_id=rrhh') && a.filtros.includes('in:role=[admin_rrhh|analista_rrhh]'))).toBe(true)
  })

  it('sin organigrama no hay candidatos: lanza (la jefatura de un involucrado no se detectaría)', async () => {
    como(RITA)
    const ctx = await requireCasos()
    const [c1] = await leerCasos(ctx.ambito, [C1])
    m.aristas = []
    await expect(getCandidatosDesignables(ctx, c1!)).rejects.toThrow('No se pudieron leer el organigrama')
    m.aristas = Array.from({ length: 1000 }, (_, i) => ({ id: `x${i}`, jefe_id: null }))
    await expect(getCandidatosDesignables(ctx, c1!)).rejects.toThrow(/recortado/)
    expect(await getCandidatosDesignables({ ...ctx, ambito: ambitoUna(E2) }, c1!)).toEqual([])
  })

  it('un receptor sin rol explícito también es candidato (de otra persona)', async () => {
    como(RITA)
    receptores.push({ id: 'r3', empresa_id: E1, employee_id: ANA })
    doble.lecturas.set('user_portal_access', { data: [
      { id: 'x1', user_id: `u-${RITA}`, portal_id: 'rrhh', role: 'analista_rrhh' },
      { id: 'x2', user_id: `u-${ANA}`, portal_id: 'rrhh', role: 'colaborador' },
    ], error: null })
    const r = await opcionesDeDesignacion(C2)
    if (!r.ok) throw new Error(r.error)
    expect(r.candidatos.map(c => c.employeeId)).toEqual([ANA])
  })

  it('nadie se designa a sí mismo: ni el receptor, ni el gestor, ni el respaldo', async () => {
    como(RITA)
    expect(await designarEnCaso(C1, RITA)).toEqual(NO_DESIGNABLE)
    expect(await designarEnCaso(C2, RITA.toUpperCase())).toEqual(NO_DESIGNABLE)
    expect(doble.escriturasHechas()).toEqual([])
    receptores.length = 0
    como(ADMIN)
    const r = await opcionesDeDesignacion(C1)
    if (!r.ok) throw new Error(r.error)
    expect(r.candidatos.map(c => c.employeeId)).not.toContain(ADMIN)
    expect(await designarEnCaso(C1, ADMIN)).toEqual(NO_DESIGNABLE)
    sinEfectos()
  })

  it('tampoco por tu ficha aunque su correo no sea el de tu sesión', async () => {
    receptores.length = 0
    como(ADMIN) // la sesión es admin@mpl.hn; la ficha de ADMIN dice adela@mpl.hn
    ;(doble.lecturas.get('employees')!.data as { id: string; email: string }[]).find(e => e.id === ADMIN)!.email = 'adela@mpl.hn'
    ;(doble.lecturas.get('portal_users')!.data as { id: string; email: string }[]).find(u => u.id === `u-${ADMIN}`)!.email = 'adela@mpl.hn'
    const r = await opcionesDeDesignacion(C1)
    if (!r.ok) throw new Error(r.error)
    expect(r.candidatos.map(c => c.employeeId)).toEqual([ANALISTA, DANI, RITA])
  })

  it('tampoco con otra ficha que lleva tu mismo correo', async () => {
    como(RITA)
    const OTRA_RITA = '57575757-5757-4757-8757-575757575757'
    ;(doble.lecturas.get('employees')!.data as unknown[]).push(
      { id: OTRA_RITA, email: ' Rita@MPL.hn ', empresa_id: E1, first_name: 'Rita', last_name: 'Duplicada', status: 'active' },
    )
    const r = await opcionesDeDesignacion(C1)
    if (!r.ok) throw new Error(r.error)
    expect(r.candidatos.map(c => c.employeeId)).not.toContain(OTRA_RITA)
    expect(await designarEnCaso(C1, OTRA_RITA)).toEqual(NO_DESIGNABLE)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('designar a un involucrado o a la jefatura de un involucrado se rechaza', async () => {
    como(RITA)
    expect(await designarEnCaso(C1, JEFA)).toEqual(NO_DESIGNABLE)
    expect(await designarEnCaso(C1, COLAB1)).toEqual(NO_DESIGNABLE)
    expect(await designarEnCaso(C1, ANA)).toEqual(NO_DESIGNABLE)
    expect(await designarEnCaso(C1, ROSA)).toEqual(NO_DESIGNABLE)
    expect(await designarEnCaso(C1, 'no-es-uuid')).toEqual(NO_DESIGNABLE)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('quien se excusó tampoco se puede designar', async () => {
    como(RITA)
    accesos.push({ id: 'a1', caso_id: C1, actor_email: 'analista@mpl.hn', accion: 'excusarse' })
    expect(await designarEnCaso(C1, ANALISTA)).toEqual(NO_DESIGNABLE)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('designar pasa el caso a en_atencion con el estado en el WHERE', async () => {
    como(RITA)
    expect(await designarEnCaso(C1, ANALISTA.toUpperCase())).toEqual({ ok: true })
    const escrituras = doble.escriturasHechas()
    expect(escrituras.map(a => `${a.tabla}:${a.op}`)).toEqual([
      'rrhh_caso_designados:insert', 'rrhh_caso_accesos:insert', 'rrhh_casos:update', 'rrhh_caso_accesos:insert',
    ])
    expect(escrituras[0]!.payload).toEqual({ caso_id: C1, employee_id: ANALISTA, designado_por_email: 'rita@mpl.hn' })
    expect(escrituras[2]!.payload).toEqual({ estado: 'en_atencion', actualizado_dia: '2026-10-21' })
    expect(escrituras[2]!.filtros).toEqual(expect.arrayContaining([`eq:id=${C1}`, 'eq:estado=nuevo', `in:empresa_id=[${E1}|${E2}]`]))
    expect(accionesDelRastro()).toEqual([
      { caso_id: C1, actor_email: 'rita@mpl.hn', accion: 'designar', objetivo_employee_id: ANALISTA },
      { caso_id: C1, actor_email: 'rita@mpl.hn', accion: 'cambiar_estado', objetivo_employee_id: null },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/casos')
  })

  it('designar en un caso que ya está en atención no toca el estado', async () => {
    como(RITA)
    expect(await designarEnCaso(C2, ANALISTA)).toEqual({ ok: true })
    expect(doble.escriturasHechas().map(a => `${a.tabla}:${a.op}`)).toEqual(['rrhh_caso_designados:insert', 'rrhh_caso_accesos:insert'])
  })

  it('si la base no designa o no cambia el estado: error genérico, sin su texto', async () => {
    como(RITA)
    doble.escrituras.set('rrhh_caso_designados', { data: null, error: { message: 'Failing row contains (rita@mpl.hn)' } })
    expect(await designarEnCaso(C1, ANALISTA)).toEqual({ ok: false, error: 'No se pudo designar, inténtalo de nuevo' })
    expect(accionesDelRastro()).toEqual([])
    expect(consola.mock.calls).toEqual([['[casos] falló: designar']])
    doble.escrituras.delete('rrhh_caso_designados')
    doble.escrituras.set('rrhh_casos', { data: [], error: null })
    expect(await designarEnCaso(C1, ANALISTA)).toEqual({ ok: false, error: 'No se pudo designar, inténtalo de nuevo' })
  })

  it('el designado no designa ni quita', async () => {
    como(DANI)
    declarado(DANI, C2)
    expect(await designarEnCaso(C2, ANALISTA)).toEqual(CASO_NO_EXISTE)
    expect(await quitarDesignadoDeCaso(C2, DANI)).toEqual(CASO_NO_EXISTE)
    expect(await opcionesDeDesignacion(C2)).toEqual(CASO_NO_EXISTE)
    sinEfectos()
  })
})

// ── Escribir, resolver, archivar ────────────────────────────────────────────────
describe('la cronología y el cierre', () => {
  it('escribir y resolver: solo designados; resolver sin texto se rechaza; archivar solo desde resuelto', async () => {
    como(DANI)
    expect(await escribirEnCaso(C2, 'nota_interna', 'Una nota')).toEqual(SIN_DECLARAR)
    expect(await resolverCaso(C2, 'Se habló', null)).toEqual(SIN_DECLARAR)
    expect(await archivarCaso(C2)).toEqual(SIN_DECLARAR)
    expect(doble.rpcs).toEqual([])
    declarado(DANI, C2)

    expect(await escribirEnCaso(C2, 'nota_interna', '  Una nota  ')).toEqual({ ok: true })
    // En un anónimo se permite: lo verá con el código.
    expect(await escribirEnCaso(C2, 'a_quien_reporta', 'Te escribimos')).toEqual({ ok: true })
    expect(doble.rpcs).toEqual([
      { nombre: 'rrhh_casos_mensaje', params: { p_caso: C2, p_tipo: 'nota_interna', p_texto: 'Una nota', p_autor: DANI } },
      { nombre: 'rrhh_casos_mensaje', params: { p_caso: C2, p_tipo: 'a_quien_reporta', p_texto: 'Te escribimos', p_autor: DANI } },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/casos')
    expect(await escribirEnCaso(C2, 'de_quien_reporta' as never, 'Me hago pasar')).toEqual(TIPO_INVALIDO)
    expect(await escribirEnCaso(C2, 'nota_interna', '   ')).toEqual({ ok: false, error: 'Escribe un mensaje' })
    expect(await resolverCaso(C2, '   ', null)).toEqual({ ok: false, error: 'Escribe cómo se resolvió el caso' })
    expect(await archivarCaso(C2)).toEqual(SOLO_RESUELTO)
    expect(doble.rpcs).toHaveLength(2)
    expect(doble.escriturasHechas()).toEqual([])

    // El gestor (RITA) no escribe.
    como(RITA)
    declarado(RITA, C2)
    expect(await escribirEnCaso(C2, 'nota_interna', 'Hola')).toEqual(CASO_NO_EXISTE)
    expect(await resolverCaso(C2, 'Se habló', null)).toEqual(CASO_NO_EXISTE)
    expect(await archivarCaso(C2)).toEqual(CASO_NO_EXISTE)
  })

  it('resolver: el mensaje va antes, después el estado con la resolución y el día, y el rastro', async () => {
    como(DANI)
    declarado(DANI, C2)
    expect(await resolverCaso(C2, ' Se habló con las partes ', ' Gracias por avisar ')).toEqual({ ok: true })
    expect(doble.rpcs).toEqual([
      { nombre: 'rrhh_casos_mensaje', params: { p_caso: C2, p_tipo: 'a_quien_reporta', p_texto: 'Gracias por avisar', p_autor: DANI } },
    ])
    const update = doble.de('rrhh_casos', 'update')
    expect(update).toHaveLength(1)
    expect(update[0]!.payload).toEqual({
      estado: 'resuelto', resolucion: 'Se habló con las partes', resuelto_dia: '2026-10-21', actualizado_dia: '2026-10-21',
    })
    expect(update[0]!.filtros).toEqual(expect.arrayContaining([`eq:id=${C2}`, 'eq:estado=en_atencion']))
    expect(accionesDelRastro()).toEqual([
      { caso_id: C2, actor_email: 'dani@mpl.hn', accion: 'cambiar_estado', objetivo_employee_id: null },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/casos')
  })

  it('resolver sin mensaje no escribe en la cronología', async () => {
    como(DANI)
    declarado(DANI, C2)
    expect(await resolverCaso(C2, 'Se habló', null)).toEqual({ ok: true })
    expect(doble.rpcs).toEqual([])
    expect(doble.de('rrhh_casos', 'update')).toHaveLength(1)
  })

  it('si el mensaje no se guarda, el caso no se cierra; el error de la base no sale', async () => {
    como(DANI)
    declarado(DANI, C2)
    doble.rpcRespuesta = { data: null, error: { message: 'rrhh_casos_mensaje: el caso está cerrado' } }
    expect(await resolverCaso(C2, 'Se habló', 'Gracias')).toEqual(ERROR_ATENDER)
    expect(doble.escriturasHechas()).toEqual([])
    expect(await escribirEnCaso(C2, 'nota_interna', 'Hola')).toEqual(ERROR_ATENDER)
    expect(JSON.stringify(consola.mock.calls)).not.toContain('cerrado')
  })

  it('si el estado no cambia (alguien lo movió), no se registra el cambio', async () => {
    como(DANI)
    declarado(DANI, C2)
    doble.escrituras.set('rrhh_casos', { data: [], error: null })
    expect(await resolverCaso(C2, 'Se habló', null)).toEqual(ERROR_ATENDER)
    expect(accionesDelRastro()).toEqual([])
  })

  it('un caso resuelto no se vuelve a resolver ni recibe mensajes; se archiva desde resuelto', async () => {
    casos[1] = { ...casos[1], estado: 'resuelto', resolucion: 'Ya', resuelto_dia: '2026-10-20' }
    como(DANI)
    declarado(DANI, C2)
    expect(await resolverCaso(C2, 'Otra resolución', null)).toEqual(CERRADO)
    expect(await escribirEnCaso(C2, 'nota_interna', 'Hola')).toEqual(CERRADO)
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.rpcs).toEqual([])
    expect(await archivarCaso(C2)).toEqual({ ok: true })
    const update = doble.de('rrhh_casos', 'update')
    expect(update[0]!.payload).toEqual({ estado: 'archivado', actualizado_dia: '2026-10-21' })
    expect(update[0]!.filtros).toEqual(expect.arrayContaining([`eq:id=${C2}`, 'eq:estado=resuelto']))
    expect(accionesDelRastro()).toEqual([
      { caso_id: C2, actor_email: 'dani@mpl.hn', accion: 'cambiar_estado', objetivo_employee_id: null },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/casos')
  })

  it('un caso nuevo con designado no se resuelve de un salto; uno archivado tampoco se archiva otra vez', async () => {
    casos[1] = { ...casos[1], estado: 'nuevo' }
    como(DANI)
    declarado(DANI, C2)
    expect(await resolverCaso(C2, 'Se habló', null)).toEqual(SOLO_EN_ATENCION)
    casos[1] = { ...casos[1], estado: 'archivado' }
    expect(await archivarCaso(C2)).toEqual(SOLO_RESUELTO)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('la vista de atención: solo el designado ya declarado, con la cronología en orden y quién reportó', async () => {
    casos[1] = { ...casos[1], reportado_por_employee_id: ANA, codigo_hash: null }
    mensajes.push(
      { id: 'm2', caso_id: C2, n: 2, tipo: 'de_quien_reporta', texto: 'Respuesta', autor_employee_id: null, creado_dia: '2026-10-21' },
      { id: 'm1', caso_id: C2, n: 1, tipo: 'nota_interna', texto: 'Nota', autor_employee_id: DANI, creado_dia: '2026-10-20', subido_por: 'quien_reporta' },
      { id: 'm3', caso_id: C1, n: 1, tipo: 'nota_interna', texto: 'De otro caso', autor_employee_id: RITA, creado_dia: '2026-10-20', subido_por: 'quien_reporta' },
    )
    como(DANI)
    const ctx = await requireCasos()
    expect(await getVistaAtencion(ctx, C2)).toBeNull()
    expect(doble.escriturasHechas()).toEqual([])
    declarado(DANI, C2)
    const v = await getVistaAtencion(ctx, C2)
    expect(v).toEqual({
      id: C2, tipo: 'queja', conNombre: true, estado: 'en_atencion', creadoDia: '2026-10-19', fechaHechos: '2026-10-18',
      descripcion: 'Pasó algo en la oficina que quiero contar.', involucrados: [], documentos: [],
      reportadoPor: 'Ana Reyes',
      mensajes: [
        { n: 1, tipo: 'nota_interna', texto: 'Nota', dia: '2026-10-20', autor: 'Dani Designado' },
        { n: 2, tipo: 'de_quien_reporta', texto: 'Respuesta', dia: '2026-10-21', autor: null },
      ],
      designados: [{ employeeId: DANI, nombre: 'Dani Designado' }],
      resolucion: null, resueltoDia: null,
    })
    expect(accionesDelRastro()).toEqual([{ caso_id: C2, actor_email: 'dani@mpl.hn', accion: 'abrir', objetivo_employee_id: null }])
    expect(doble.de('rrhh_caso_mensajes', 'select').at(-1)!.filtros).toContain(`eq:caso_id=${C2}`)
  })

  it('si el organigrama llega vacío al armar la vista, lanza (falla cerrado)', async () => {
    como(DANI)
    declarado(DANI, C2)
    m.colaAristas = [m.aristas, []]
    await expect(getVistaAtencion(await requireCasos(), C2)).rejects.toThrow('No se pudieron leer el organigrama')
  })

  it('si el rastro de abrir no se guarda, la vista de atención no se arma', async () => {
    como(DANI)
    declarado(DANI, C2)
    doble.escrituras.set('rrhh_caso_accesos', { data: null, error: { message: 'x' } })
    await expect(getVistaAtencion(await requireCasos(), C2)).rejects.toThrow('No se pudo registrar el acceso al caso')
    expect(doble.de('rrhh_casos', 'select').some(a => a.columnas.includes('descripcion'))).toBe(false)
    expect(doble.de('rrhh_caso_mensajes')).toEqual([])
  })

  it('la vista de atención de un anónimo no tiene a quién reportó; el receptor no la abre', async () => {
    como(DANI)
    declarado(DANI, C2)
    expect(await getVistaAtencion(await requireCasos(), C2)).toMatchObject({ conNombre: false, reportadoPor: null })
    como(RITA)
    declarado(RITA, C1)
    expect(await getVistaAtencion(await requireCasos(), C1)).toBeNull()
    expect(await getVistaAtencion(await requireCasos(), 'no-es-uuid')).toBeNull()
  })
})

// ── Documentos ──────────────────────────────────────────────────────────────────
describe('los documentos', () => {
  it('el documento de RRHH va a casos/<uuid> y se descarga con su nombre por 60 s', async () => {
    como(DANI)
    declarado(DANI, C2)
    const u = await crearUrlDocumentoCaso(C2, 'acta de Ana.pdf', 'application/pdf', 10)
    if (!u.ok) throw new Error(u.error)
    expect(u.path).toMatch(PATH_UUID)
    expect(almacen.urlsDeSubida).toEqual([{ bucket: 'rrhh-documentos', path: u.path, opciones: undefined }])

    subido(u.path)
    almacen.listarSubidas = true
    expect(await registrarDocumentoCaso(C2, { path: u.path, nombre: 'acta de Ana.pdf', tipoMime: 'application/pdf', bytes: 10 }))
      .toEqual({ ok: true })
    expect(doble.de('rrhh_caso_documentos', 'insert')[0]!.payload).toEqual({
      caso_id: C2, storage_path: u.path, nombre: 'acta_de_Ana.pdf', tipo_mime: 'application/pdf', tamano_bytes: 10,
      subido_por: 'rrhh', autor_employee_id: DANI,
    })
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh/casos')

    documentos.push({ id: DOC, caso_id: C2, storage_path: u.path, nombre: 'acta_de_Ana.pdf', creado_dia: '2026-10-21', subido_por: 'rrhh' })
    expect(await descargarDocumentoCaso(C2, DOC.toUpperCase())).toEqual({ ok: true, url: `https://firmada.test/${u.path}` })
    expect(almacen.firmadas).toEqual([{ path: u.path, segundos: 60, opciones: { download: 'acta_de_Ana.pdf' } }])
    expect(accionesDelRastro().at(-1)).toEqual({ caso_id: C2, actor_email: 'dani@mpl.hn', accion: 'abrir', objetivo_employee_id: null })
  })

  it('el receptor ya declarado descarga; sin declarar, no', async () => {
    como(RITA)
    documentos.push({ id: DOC, caso_id: C1, storage_path: PATH_DOC, nombre: 'Adjunto 1', creado_dia: '2026-10-20', subido_por: 'quien_reporta' })
    expect(await descargarDocumentoCaso(C1, DOC)).toEqual(SIN_DECLARAR)
    expect(almacen.firmadas).toEqual([])
    declarado(RITA, C1)
    expect(await descargarDocumentoCaso(C1, DOC)).toEqual({ ok: true, url: `https://firmada.test/${PATH_DOC}` })
    expect(almacen.firmadas[0]!.opciones).toEqual({ download: 'Adjunto 1' })
  })

  it('el gestor que quita a todos no ve ni descarga los documentos de RRHH', async () => {
    const DOC_RRHH = 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4'
    documentos.push(
      { id: DOC, caso_id: C2, storage_path: PATH_DOC, nombre: 'Adjunto 1', creado_dia: '2026-10-19', subido_por: 'quien_reporta' },
      { id: DOC_RRHH, caso_id: C2, storage_path: 'casos/b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', nombre: 'acta interna.pdf', creado_dia: '2026-10-20', subido_por: 'rrhh' },
    )
    como(RITA)
    expect(await quitarDesignadoDeCaso(C2, DANI)).toEqual({ ok: true })
    designados[0] = { ...designados[0], quitado_dia: '2026-10-21' } // lo que hizo la base
    declarado(RITA, C2)
    const r = await abrirParaRecibir(C2)
    if (!r.ok) throw new Error(r.error)
    expect(r.vista.documentos).toEqual([{ id: DOC, nombre: 'Adjunto 1' }])
    expect(JSON.stringify(r)).not.toContain('acta interna')
    expect(doble.de('rrhh_caso_documentos', 'select').at(-1)!.filtros).toContain('eq:subido_por=quien_reporta')
    const firmadasAntes = almacen.firmadas.length
    expect(await descargarDocumentoCaso(C2, DOC_RRHH)).toEqual(DOC_NO_EXISTE)
    expect(almacen.firmadas).toHaveLength(firmadasAntes)
    // El de RRHH da lo mismo que uno que no existe: no se sabe que está ahí.
    expect(await descargarDocumentoCaso(C2, INEXISTENTE)).toEqual(DOC_NO_EXISTE)
  })

  it('el receptor sí ve y descarga los de quien reporta; el designado, también los de RRHH', async () => {
    const DOC_RRHH = 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4'
    documentos.push(
      { id: DOC, caso_id: C1, storage_path: PATH_DOC, nombre: 'Adjunto 1', creado_dia: '2026-10-20', subido_por: 'quien_reporta' },
      { id: DOC_RRHH, caso_id: C2, storage_path: PATH_DOC, nombre: 'acta interna.pdf', creado_dia: '2026-10-20', subido_por: 'rrhh' },
    )
    como(RITA)
    declarado(RITA, C1)
    expect(await descargarDocumentoCaso(C1, DOC)).toEqual({ ok: true, url: `https://firmada.test/${PATH_DOC}` })
    const lecturasAntes = doble.de('rrhh_caso_documentos', 'select').length
    como(DANI)
    declarado(DANI, C2)
    expect(await descargarDocumentoCaso(C2, DOC_RRHH)).toEqual({ ok: true, url: `https://firmada.test/${PATH_DOC}` })
    expect((await getVistaAtencion(await requireCasos(), C2))!.documentos).toEqual([{ id: DOC_RRHH, nombre: 'acta interna.pdf' }])
    expect(doble.de('rrhh_caso_documentos', 'select').slice(lecturasAntes).some(a => a.filtros.includes('eq:subido_por=quien_reporta'))).toBe(false)
  })

  it('un documento de otro caso, inexistente o con id inválido no se descarga', async () => {
    como(DANI)
    declarado(DANI, C2)
    documentos.push({ id: DOC, caso_id: C1, storage_path: PATH_DOC, nombre: 'ajeno.pdf', creado_dia: '2026-10-20', subido_por: 'quien_reporta' })
    expect(await descargarDocumentoCaso(C2, DOC)).toEqual(DOC_NO_EXISTE)
    expect(await descargarDocumentoCaso(C2, INEXISTENTE)).toEqual(DOC_NO_EXISTE)
    expect(await descargarDocumentoCaso(C2, 'no-es-uuid')).toEqual(DOC_NO_EXISTE)
    expect(almacen.firmadas).toEqual([])
    expect(doble.de('rrhh_caso_documentos', 'select')[0]!.filtros).toEqual(expect.arrayContaining([`eq:id=${DOC}`, `eq:caso_id=${C2}`]))
  })

  it('si Storage no firma, error genérico', async () => {
    como(DANI)
    declarado(DANI, C2)
    documentos.push({ id: DOC, caso_id: C2, storage_path: PATH_DOC, nombre: 'a.pdf', creado_dia: '2026-10-20', subido_por: 'quien_reporta' })
    almacen.errorFirmada = { message: 'storage caído' }
    expect(await descargarDocumentoCaso(C2, DOC)).toEqual({ ok: false, error: 'No se pudo preparar el archivo, inténtalo de nuevo' })
    expect(consola.mock.calls).toEqual([['[casos] falló: documento']])
  })

  it('subir exige ser designado y declarado, y un archivo válido', async () => {
    como(DANI)
    expect(await crearUrlDocumentoCaso(C2, 'a.pdf', 'application/pdf', 10)).toEqual(SIN_DECLARAR)
    declarado(DANI, C2)
    expect(await crearUrlDocumentoCaso(C2, 'a.exe', 'application/x-msdownload', 10)).toEqual({ ok: false, error: 'Solo se permiten PDF e imágenes' })
    expect(almacen.urlsDeSubida).toEqual([])
    como(RITA)
    declarado(RITA, C1)
    expect(await crearUrlDocumentoCaso(C1, 'a.pdf', 'application/pdf', 10)).toEqual(CASO_NO_EXISTE)
    expect(await registrarDocumentoCaso(C1, ADJUNTO)).toEqual(CASO_NO_EXISTE)
  })

  it.each(['resuelto', 'archivado'])('en un caso %s no se sube ni se registra nada, y lo subido se descarta', async estado => {
    casos[1] = { ...casos[1], estado, resolucion: 'Ya', resuelto_dia: '2026-10-20' }
    como(DANI)
    declarado(DANI, C2)
    expect(await crearUrlDocumentoCaso(C2, 'a.pdf', 'application/pdf', 10)).toEqual(CERRADO)
    expect(almacen.urlsDeSubida).toEqual([])
    subido(PATH_DOC)
    almacen.listarSubidas = true
    expect(await registrarDocumentoCaso(C2, ADJUNTO)).toEqual(CERRADO)
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
    expect(almacen.borrados).toEqual([PATH_DOC])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('un adjunto inválido o que no está en el bucket no se registra y se descarta', async () => {
    como(DANI)
    expect(await registrarDocumentoCaso(C2, ADJUNTO)).toEqual(SIN_DECLARAR)
    expect(almacen.borrados).toEqual([])
    declarado(DANI, C2)
    almacen.listarSubidas = true
    expect(await registrarDocumentoCaso(C2, { ...ADJUNTO, extra: 1 })).toEqual({ ok: false, error: 'La solicitud trae datos que no se aceptan' })
    expect(almacen.borrados).toEqual([PATH_DOC])
    expect(await registrarDocumentoCaso(C2, ADJUNTO)).toEqual(DOC_NO_GUARDADO)
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
    expect(await registrarDocumentoCaso(C2, 'basura')).toEqual({ ok: false, error: 'Los datos enviados no son válidos' })
  })
})

// ── Topes de los adjuntos (NOTA de la Task 8) ───────────────────────────────────
describe('los topes de adjuntos-server', () => {
  const paths = Array.from({ length: 12 }, (_, i) => `casos/b1b1b1b1-b1b1-4b1b-8b1b-${String(i).padStart(12, '0')}`)

  it('descartarAdjuntos borra como mucho 10 objetos', async () => {
    await descartarAdjuntos(paths)
    expect(almacen.borrados).toEqual(paths.slice(0, 10))
  })

  it('registrarAdjuntos verifica como mucho 3 y cuenta el resto como no guardados', async () => {
    almacen.listarSubidas = true
    for (const x of paths.slice(0, 5)) subido(x)
    const r = await registrarAdjuntos(C2, paths.slice(0, 5).map(x => ({ ...ADJUNTO, path: x })), 'rrhh', { conNombre: true, autor: DANI })
    expect(r).toEqual({ guardados: 3, fallidos: 2 })
    expect(almacen.listados).toHaveLength(3)
    expect(doble.de('rrhh_caso_documentos', 'insert')).toHaveLength(3)
  })
})

// ── La fachada ──────────────────────────────────────────────────────────────────
describe('atencion-actions.ts', () => {
  it('atencion-actions.ts solo exporta funciones async', () => {
    const fuente = readFileSync(join(__dirname, 'atencion-actions.ts'), 'utf8')
    const lineas = fuente
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(/\r?\n/)
      .map(l => l.replace(/\/\/.*$/, '').trim())
    expect(lineas[0]).toBe("'use server'")
    const exports = lineas.filter(l => /^export\b/.test(l))
    expect(exports).toHaveLength(11)
    for (const l of exports) expect(l).toMatch(/^export (async function \w+|type \w+)/)
  })

  it('no usa logActivity, activity_log, rrhh_movimientos ni console', () => {
    for (const archivo of ['atencion-actions.ts', 'casos-server.ts']) {
      const codigo = readFileSync(join(__dirname, archivo), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(/\r?\n/)
        .map(l => l.replace(/\/\/.*$/, ''))
        .join('\n')
      for (const prohibido of ['logActivity', 'activity_log', 'rrhh_movimientos', 'console.', 'details']) {
        expect(codigo, `${archivo}: ${prohibido}`).not.toContain(prohibido)
      }
    }
  })
})
