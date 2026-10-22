import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ambitoUna } from '@/lib/empresas/ambito'
import { almacen, doble } from '../tramites/doble-supabase'
import { hashCodigo, normalizarCodigo } from './codigo'
import { claveDeIntentos } from './intentos'
import { RUTA_CASOS } from './tipos'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  falloGuard: null as Error | null,
  rrhh: null as unknown,
  employeeId: null as string | null,
  revalidatePath: vi.fn(),
  programados: [] as (() => unknown)[],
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
    return m.rrhh
  },
  miColaboradorId: async () => m.employeeId,
  getAristasMando: async () => [],
}))
vi.mock('@/lib/portal-admin/queries', () => ({
  getPortalUserByEmail: async () => ({ email: 'colab2@prueba.local', active: true, is_super_admin: false, access: [] }),
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { m.programados.push(fn) } }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-21' }))

const {
  consultarPorCodigo, crearUrlAdjuntoCaso, descartarSubidasCaso, opcionesDeReporte, reportarCaso, responderMiCaso, responderPorCodigo,
} = await import('./casos-actions')
const { fichasDeEmpresa, getMiCaso, getMisCasos } = await import('./casos-server')
const { registrarAdjuntos, rutaAdjuntoCaso } = await import('./adjuntos-server')
type ContextoCasos = import('./guard-casos').ContextoCasos
const { ambitoVarias } = await import('@/lib/empresas/ambito')

// ── El mundo de prueba ──────────────────────────────────────────────────────────
const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'
const E3 = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3' // fuera del ámbito
const YO = '11111111-1111-4111-8111-111111111111'
const BETO = '44444444-4444-4444-8444-444444444444' // E1
const ROSA = '66666666-6666-4666-8666-666666666666' // E2
const CASO_NUEVO = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a'
const MIO = '99999999-9999-4999-8999-999999999999'
const AJENO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const ANONIMO = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const BUENO = 'ABCDE-FGHJK-MNPQR-STVWX'
const HASH_BUENO = hashCodigo(normalizarCodigo(BUENO)!)
const SECRETO = 'secreto-de-prueba'
const CORREO = 'colab2@prueba.local'
const CLAVE = claveDeIntentos(CORREO, '2026-10-21', SECRETO)

const NO_HAY_FICHA = { ok: false, error: 'Para reportar necesitas una ficha en el padrón de Recursos Humanos' }
const POCOS = { ok: false, error: 'En tu empresa todavía no se puede reportar de forma anónima: hace falta un mínimo de 5 personas' }
const CODIGO_MALO = { ok: false, error: 'Ese código no corresponde a ningún caso' }
const DEMASIADOS = { ok: false, error: 'Probaste demasiados códigos hoy. Vuelve a intentarlo mañana.' }
const SIN_COMPROBAR = { ok: false, error: 'No se pudo comprobar el código, inténtalo más tarde' }
const CASO_NO_EXISTE = { ok: false, error: 'Ese caso no existe' }

const persona = (id: string, empresa: string, nombre = 'Persona', apellido = 'X', status = 'active') => ({
  id, empresa_id: empresa, first_name: nombre, last_name: apellido, status,
})
const PADRON = [
  persona(YO, E1, 'Colaborador', 'Dos'), persona(BETO, E1, 'Beto', 'Mejía'), persona(ROSA, E2, 'Rosa', 'Paz'),
  persona('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', E1), persona('a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2', E1),
  persona('a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3', E1),
]
const caso = (id: string, o: {
  reportado?: string | null; hash?: string | null; estado?: string; empresa?: string; dia?: string; actualizado?: string
} = {}) => ({
  id, empresa_id: o.empresa ?? E1, tipo: 'queja', estado: o.estado ?? 'nuevo', creado_dia: o.dia ?? '2026-10-20',
  actualizado_dia: o.actualizado ?? '2026-10-21', reportado_por_employee_id: o.reportado ?? null, codigo_hash: o.hash ?? null,
})
const mensaje = (casoId: string, n: number, tipo: string, texto: string, autor: string | null = null) => ({
  caso_id: casoId, n, tipo, texto, autor_employee_id: autor, creado_dia: '2026-10-21',
})
// I2: lo que liga a quien reporta con su caso se lee por rpc (POST), no por GET. El doble no filtra:
// devuelve lo cargado y el código vuelve a filtrar en memoria.
const POR_CODIGO = 'rrhh_casos_por_codigo'
const MENSAJES = 'rrhh_caso_mensajes_para_reportante'
const REGISTRADOS = 'rrhh_caso_documentos_registrados'
const FICHAS = 'rrhh_fichas_de_empresa'
const LECTURAS_RPC = [POR_CODIGO, MENSAJES, REGISTRADOS, FICHAS]
const leeRpc = (nombre: string, data: unknown) => doble.rpcPorNombre.set(nombre, { data, error: null })
/** El padrón también responde la validación de involucrados (`rrhh_fichas_de_empresa`, por rpc). */
const lee = (tabla: string, data: unknown[]) => {
  doble.lecturas.set(tabla, { data, error: null })
  if (tabla === 'employees') leeRpc(FICHAS, data)
}
/** Las lecturas por rpc del caso vacías: sin esto caerían en `rpcRespuesta` (la de las escrituras). */
function lecturasRpcVacias() {
  for (const n of [POR_CODIGO, MENSAJES, REGISTRADOS]) leeRpc(n, [])
}
/** Las rpc que escriben (crear, mensaje, intento fallido), sin las lecturas. */
const rpcsQueEscriben = () => doble.rpcs.filter(r => !LECTURAS_RPC.includes(r.nombre))

const ENTRADA = {
  tipo: 'queja', descripcion: 'Pasó algo en la oficina que quiero contar.', fechaHechos: '2026-10-20',
  involucrados: [{ employeeId: BETO }, { nombreLibre: 'Alguien de afuera' }], anonimo: false, adjuntos: [],
}
const ANONIMA = { ...ENTRADA, anonimo: true }

let consola: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  doble.reiniciar()
  m.falloGuard = null
  m.employeeId = YO
  m.revalidatePath.mockClear()
  m.programados = []
  m.rrhh = {
    email: 'Colab2@Prueba.local', perms: {}, alcance: { tipo: 'propio' }, ambito: ambitoUna(E1),
    empresas: [{ id: E1, nombre: 'MPL' }, { id: E2, nombre: 'AISA' }], puedeVerConsolidado: false,
  }
  vi.stubEnv('AUTH_SECRET', SECRETO)
  lee('employees', PADRON)
  doble.rpcRespuesta = { data: CASO_NUEVO, error: null }
  lecturasRpcVacias()
  consola = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  consola.mockRestore()
})

// ── Reportar ────────────────────────────────────────────────────────────────────
describe('reportarCaso', () => {
  it('con nombre: crea por rrhh_casos_crear con la persona y sin código', async () => {
    const r = await reportarCaso(ENTRADA)
    expect(r).toEqual({ ok: true, modo: 'con_nombre', id: CASO_NUEVO })
    expect(rpcsQueEscriben()).toHaveLength(1)
    expect(rpcsQueEscriben()[0]).toEqual({
      nombre: 'rrhh_casos_crear',
      params: {
        p_empresa: E1, p_tipo: 'queja', p_descripcion: ENTRADA.descripcion, p_fecha_hechos: '2026-10-20',
        p_reportado_por: YO, p_codigo_hash: null,
        p_involucrados: [{ employee_id: BETO }, { nombre_libre: 'Alguien de afuera' }],
      },
    })
    expect(m.revalidatePath).toHaveBeenCalledWith(RUTA_CASOS)
  })

  it('anónimo: el código vuelve una sola vez y solo su hash va a la base', async () => {
    const r = await reportarCaso(ANONIMA)
    if (!r.ok || r.modo !== 'anonimo') throw new Error('se esperaba un reporte anónimo')
    expect(Object.keys(r).sort()).toEqual(['codigo', 'modo', 'ok'])
    expect(r.codigo).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{5}$/)
    const p = rpcsQueEscriben()[0]!.params
    expect(p.p_reportado_por).toBeNull()
    expect(p.p_codigo_hash).toBe(hashCodigo(normalizarCodigo(r.codigo)!))
    expect(JSON.stringify(doble.rpcs)).not.toContain(r.codigo.replaceAll('-', ''))
    expect(JSON.stringify(doble.rpcs)).not.toContain(r.codigo)
    expect(m.revalidatePath).not.toHaveBeenCalled()
    expect(m.programados).toEqual([])
  })

  it('dos reportes anónimos no comparten código', async () => {
    const a = await reportarCaso(ANONIMA)
    const b = await reportarCaso(ANONIMA)
    if (!a.ok || a.modo !== 'anonimo' || !b.ok || b.modo !== 'anonimo') throw new Error()
    expect(a.codigo).not.toBe(b.codigo)
  })

  it('anónimo con 4 activos se rechaza y no escribe nada', async () => {
    doble.colas.set('employees', [{ data: PADRON, error: null }, { data: PADRON.slice(0, 4), error: null }])
    expect(await reportarCaso(ANONIMA)).toEqual(POCOS)
    expect(doble.rpcs).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
    const conteo = doble.de('employees').find(a => a.opciones?.head)
    expect(conteo?.opciones).toEqual({ count: 'exact', head: true })
    expect(conteo?.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${E1}`, 'eq:status=active']))
  })

  it('anónimo con 5 activos sí se registra', async () => {
    doble.colas.set('employees', [{ data: PADRON, error: null }, { data: PADRON.slice(0, 5), error: null }])
    expect(await reportarCaso(ANONIMA)).toMatchObject({ ok: true, modo: 'anonimo' })
  })

  it('con nombre también cuenta (I2: la misma petición que el anónimo), pero el conteo no lo frena', async () => {
    doble.colas.set('employees', [{ data: PADRON, error: null }, { data: PADRON.slice(0, 1), error: null }])
    expect(await reportarCaso({ ...ENTRADA, involucrados: [] })).toMatchObject({ ok: true, modo: 'con_nombre' })
    const conteo = doble.de('employees').filter(a => a.opciones?.head)
    expect(conteo).toHaveLength(1)
    expect(conteo[0]!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${E1}`, 'eq:status=active']))
  })

  it('con nombre, si no se puede contar, el caso igual se registra', async () => {
    doble.colas.set('employees', [{ data: PADRON, error: null }, { data: null, error: { message: 'x' } }])
    expect(await reportarCaso({ ...ENTRADA, involucrados: [] })).toMatchObject({ ok: true, modo: 'con_nombre' })
    expect(rpcsQueEscriben().map(r => r.nombre)).toEqual(['rrhh_casos_crear'])
  })

  it('sin ficha no reporta', async () => {
    m.employeeId = null
    expect(await reportarCaso(ENTRADA)).toEqual(NO_HAY_FICHA)
    expect(await reportarCaso(ANONIMA)).toEqual(NO_HAY_FICHA)
    expect(doble.rpcs).toEqual([])
  })

  it('una ficha fuera de tus empresas es como no tener ficha', async () => {
    lee('employees', [persona(YO, E3), ...PADRON.slice(1)])
    expect(await reportarCaso(ENTRADA)).toEqual(NO_HAY_FICHA)
    expect(doble.rpcs).toEqual([])
  })

  it('un involucrado de otra empresa o yo mismo se rechaza', async () => {
    const otra = await reportarCaso({ ...ENTRADA, involucrados: [{ employeeId: ROSA }] })
    expect(otra).toEqual({ ok: false, error: 'Una de las personas involucradas no es válida' })
    const fantasma = await reportarCaso({ ...ENTRADA, involucrados: [{ employeeId: 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0' }] })
    expect(fantasma).toEqual({ ok: false, error: 'Una de las personas involucradas no es válida' })
    const yo = await reportarCaso({ ...ANONIMA, involucrados: [{ employeeId: YO.toUpperCase() }] })
    expect(yo).toEqual({ ok: false, error: 'No puedes ponerte como persona involucrada' })
    expect(rpcsQueEscriben()).toEqual([])
  })

  it('I2: los involucrados se validan por rpc (POST), nunca con sus ids en una URL', async () => {
    expect(await reportarCaso({ ...ANONIMA, involucrados: [{ employeeId: BETO.toUpperCase() }, { employeeId: BETO }] }))
      .toMatchObject({ ok: true, modo: 'anonimo' })
    expect(doble.rpcs.filter(r => r.nombre === FICHAS).map(r => r.params)).toEqual([{ p_ids: [BETO], p_empresa: E1 }])
    expect(doble.de('employees').some(a => a.filtros.some(f => f.startsWith('in:id=')))).toBe(false)
    expect(JSON.stringify(doble.peticiones)).not.toContain(BETO)
  })

  it('una ficha que la base devuelve de otra empresa, o que no se pidió, no vale (se vuelve a filtrar)', async () => {
    leeRpc(FICHAS, [persona(BETO, E2)])
    expect(await reportarCaso({ ...ENTRADA, involucrados: [{ employeeId: BETO }] }))
      .toEqual({ ok: false, error: 'Una de las personas involucradas no es válida' })
    leeRpc(FICHAS, [persona('f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0', E1)])
    expect(await reportarCaso({ ...ENTRADA, involucrados: [{ employeeId: BETO }] }))
      .toEqual({ ok: false, error: 'Una de las personas involucradas no es válida' })
    expect(rpcsQueEscriben()).toEqual([])
  })

  it('fichasDeEmpresa: solo los ids pedidos, de esa empresa y del ámbito; sin pedidos válidos no consulta', async () => {
    const OTRA = 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0'
    const c = { email: CORREO, employeeId: YO, ambito: ambitoUna(E1), empresas: [E1], adminRrhhExplicito: false }
    leeRpc(FICHAS, [persona(BETO, E1), persona(OTRA, E1), persona(ROSA, E2)])
    expect([...await fichasDeEmpresa(c, [BETO.toUpperCase(), ROSA, 'no-es-uuid'], E1)]).toEqual([BETO])
    expect(doble.rpcs.filter(r => r.nombre === FICHAS).map(r => r.params)).toEqual([{ p_ids: [BETO, ROSA], p_empresa: E1 }])
    doble.rpcs = []
    expect(await fichasDeEmpresa(c, ['no-es-uuid'], E1)).toEqual(new Set())
    expect(await fichasDeEmpresa(c, [BETO], E2)).toEqual(new Set())
    expect(doble.rpcs).toEqual([])
  })

  it('si la validación de fichas falla o trae algo raro: genérico y no se crea nada', async () => {
    doble.rpcPorNombre.set(FICHAS, { data: null, error: { message: 'boom colab2@prueba.local' } })
    expect(await reportarCaso(ENTRADA)).toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    leeRpc(FICHAS, 'raro')
    expect(await reportarCaso(ENTRADA)).toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    expect(rpcsQueEscriben()).toEqual([])
    expect(JSON.stringify(consola.mock.calls)).not.toContain('colab2')
  })

  it('la empresa del caso es la de la ficha aunque la franja muestre otra', async () => {
    lee('employees', [persona(YO, E2), persona(ROSA, E2), ...PADRON.slice(1)])
    const r = await reportarCaso({ ...ENTRADA, involucrados: [{ employeeId: ROSA }] })
    expect(r).toMatchObject({ ok: true })
    expect(rpcsQueEscriben()[0]!.params.p_empresa).toBe(E2)
  })

  it('una entrada inválida devuelve el mensaje del esquema y no escribe', async () => {
    expect(await reportarCaso({ ...ENTRADA, descripcion: 'corto' }))
      .toEqual({ ok: false, error: 'Cuenta un poco más qué pasó (al menos 20 caracteres)' })
    expect(await reportarCaso({ ...ENTRADA, reportadoPor: BETO }))
      .toEqual({ ok: false, error: 'La solicitud trae datos que no se aceptan' })
    expect(await reportarCaso({ ...ENTRADA, fechaHechos: '2026-10-22' }))
      .toEqual({ ok: false, error: 'La fecha de los hechos no puede ser futura' })
    expect(doble.rpcs).toEqual([])
  })

  it('si la base falla: mensaje genérico, sin su texto, y solo la etapa en el registro', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'Failing row contains (colab2@prueba.local)' } }
    const r = await reportarCaso(ENTRADA)
    expect(r).toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    expect(consola.mock.calls).toEqual([['[casos] falló: reportar']])
  })

  it('un error de la base con id, o un id que no es uuid, no se toma como caso creado', async () => {
    doble.rpcRespuesta = { data: CASO_NUEVO, error: { message: 'x' } }
    expect(await reportarCaso(ENTRADA)).toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    doble.rpcRespuesta = { data: 'nuevo', error: null }
    expect(await reportarCaso(ENTRADA)).toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
  })

  it('si no se puede contar a las personas, el anónimo no se registra', async () => {
    doble.colas.set('employees', [{ data: PADRON, error: null }, { data: null, error: { message: 'x' } }])
    expect(await reportarCaso(ANONIMA)).toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    expect(doble.rpcs).toEqual([])
  })

  it('una lectura que lanza también da el mensaje genérico', async () => {
    doble.lecturas.set('employees', { data: null, error: { message: 'boom colab2@prueba.local' } })
    expect(await reportarCaso(ENTRADA)).toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    expect(JSON.stringify(consola.mock.calls)).not.toContain('colab2')
  })

  it('el guard se traduce', async () => {
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'x')
    expect(await reportarCaso(ENTRADA)).toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
  })

})

// ── Adjuntos ────────────────────────────────────────────────────────────────────
const PATH_UUID = /^casos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const P1 = 'casos/b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'
const P2 = 'casos/b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
const P3 = 'casos/b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3'
const P4 = 'casos/b4b4b4b4-b4b4-4b4b-8b4b-b4b4b4b4b4b4'
const NO_GUARDADO = 'El caso quedó registrado, pero no se pudo guardar uno de los archivos'
const adjunto = (path: string, nombre = 'foto de Ana.jpg', tipoMime = 'image/jpeg', bytes = 1000) => ({ path, nombre, tipoMime, bytes })
/** Lo que el navegador subió con la URL firmada: queda en el bucket con su tamaño y su tipo. */
const subido = (path: string, bytes = 1000, tipo = 'image/jpeg') => {
  almacen.subidas.push({ bucket: 'rrhh-documentos', path, bytes: new Uint8Array(bytes), tamano: bytes, contentType: tipo, upsert: undefined })
}

describe('crearUrlAdjuntoCaso', () => {
  beforeEach(() => almacen.reiniciar())

  it('el path es casos/<uuid> sin nombre, y la URL firmada se pide sin metadata', async () => {
    const r = await crearUrlAdjuntoCaso('foto de Ana.jpg', 'image/jpeg', 1000); if (!r.ok) throw new Error(r.error)
    expect(r.path).toMatch(PATH_UUID)
    expect(r.url).toBe(`https://subida.test/${r.path}`)
    expect(almacen.urlsDeSubida.at(-1)).toEqual({ bucket: 'rrhh-documentos', path: r.path, opciones: undefined })
    expect(almacen.urlsDeSubida).toHaveLength(1)
    expect(JSON.stringify({ e: doble.escriturasHechas(), r: doble.rpcs })).not.toContain('Ana')
  })

  it('cada URL es un objeto nuevo', async () => {
    const a = await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 10)
    const b = await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 10)
    if (!a.ok || !b.ok) throw new Error()
    expect(a.path).not.toBe(b.path)
  })

  it('un tipo no permitido o de más de 10 MB no pide URL', async () => {
    expect(await crearUrlAdjuntoCaso('a.exe', 'application/x-msdownload', 10))
      .toEqual({ ok: false, error: 'Solo se permiten PDF e imágenes' })
    expect(await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 10 * 1024 * 1024 + 1))
      .toEqual({ ok: false, error: 'El archivo pesa más de 10 MB' })
    expect(await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 0)).toEqual({ ok: false, error: 'El archivo está vacío' })
    expect(await crearUrlAdjuntoCaso('  ', 'application/pdf', 10)).toEqual({ ok: false, error: 'El nombre del archivo no es válido' })
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('justo 10 MB sí pide URL', async () => {
    expect(await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 10 * 1024 * 1024)).toMatchObject({ ok: true })
  })

  it('sin ficha no pide URL', async () => {
    m.employeeId = null
    expect(await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 10)).toEqual(NO_HAY_FICHA)
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('el guard se traduce', async () => {
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'x')
    expect(await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 10))
      .toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('si Storage falla: mensaje genérico, sin su texto, y solo la etapa en el registro', async () => {
    almacen.errorUrlSubida = { message: 'bucket caído colab2@prueba.local' }
    expect(await crearUrlAdjuntoCaso('a.pdf', 'application/pdf', 10))
      .toEqual({ ok: false, error: 'No se pudo preparar la subida del archivo, inténtalo de nuevo' })
    expect(consola.mock.calls).toEqual([['[casos] falló: adjuntar']])
  })
})

describe('descartarSubidasCaso', () => {
  const NO_VALIDOS = { ok: false, error: 'Los adjuntos no son válidos' }
  beforeEach(() => {
    almacen.reiniciar()
    almacen.listarSubidas = true
  })

  it('borra lo subido en ese envío que ninguna fila registra (delega en descartarAdjuntos)', async () => {
    subido(P1); subido(P2)
    leeRpc(REGISTRADOS, [{ storage_path: P2 }])
    expect(await descartarSubidasCaso([P1, P2])).toEqual({ ok: true })
    // P2 ya es de un caso: jamás se borra.
    expect(almacen.borrados).toEqual([P1])
    expect(doble.rpcs.filter(r => r.nombre === REGISTRADOS).map(r => r.params)).toEqual([{ p_paths: [P1, P2] }])
  })

  it('sin sesión no borra nada', async () => {
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'x')
    expect(await descartarSubidasCaso([P1])).toEqual({ ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' })
    expect(almacen.borrados).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('sin ficha no borra nada', async () => {
    m.employeeId = null
    expect(await descartarSubidasCaso([P1])).toEqual(NO_HAY_FICHA)
    expect(almacen.borrados).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('un path que no es casos/<uuid v4> se rechaza entero, sin borrar nada', async () => {
    for (const malo of [
      [P1, 'casos/../rrhh/documento.pdf'], ['../casos/b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'],
      ['empleados/b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'], [`${P1}/x`], ['casos/b1b1b1b1-b1b1-1b1b-8b1b-b1b1b1b1b1b1'],
      [P1, 7], 'casos/b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1', null, { 0: P1 },
    ]) {
      expect(await descartarSubidasCaso(malo), JSON.stringify(malo)).toEqual(NO_VALIDOS)
    }
    expect(almacen.borrados).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('más de MAX_ADJUNTOS paths se rechaza, sin borrar nada', async () => {
    expect(await descartarSubidasCaso([P1, P2, P3, P4])).toEqual(NO_VALIDOS)
    expect(almacen.borrados).toEqual([])
    expect(await descartarSubidasCaso([P1, P2, P3])).toEqual({ ok: true })
    expect(almacen.borrados).toEqual([P1, P2, P3])
  })
})

describe('reportarCaso con adjuntos', () => {
  beforeEach(() => {
    almacen.reiniciar()
    almacen.listarSubidas = true
  })

  it('anónimo: el documento se guarda como "Adjunto 1", sin autor y sin el nombre original', async () => {
    subido(P1)
    const r = await reportarCaso({ ...ANONIMA, adjuntos: [adjunto(P1)] })
    if (!r.ok || r.modo !== 'anonimo') throw new Error('se esperaba un reporte anónimo')
    expect(Object.keys(r).sort()).toEqual(['codigo', 'modo', 'ok'])
    const inserts = doble.de('rrhh_caso_documentos', 'insert')
    expect(inserts).toHaveLength(1)
    expect(inserts[0]!.payload).toStrictEqual({
      caso_id: CASO_NUEVO, storage_path: P1, nombre: 'Adjunto 1', tipo_mime: 'image/jpeg', tamano_bytes: 1000,
      subido_por: 'quien_reporta', autor_employee_id: null,
    })
    expect(JSON.stringify(doble.escriturasHechas())).not.toContain('foto de Ana')
    expect(JSON.stringify(doble.escriturasHechas())).not.toContain('Ana')
    expect(JSON.stringify(doble.escriturasHechas())).not.toContain(YO)
  })

  it('anónimo con varios: Adjunto 1, 2 y 3 en el orden en que llegaron', async () => {
    subido(P1); subido(P2, 20, 'application/pdf'); subido(P3)
    await reportarCaso({ ...ANONIMA, adjuntos: [adjunto(P1), adjunto(P2, 'b.pdf', 'application/pdf', 20), adjunto(P3)] })
    expect(doble.de('rrhh_caso_documentos', 'insert').map(a => (a.payload as { nombre: string }).nombre))
      .toEqual(['Adjunto 1', 'Adjunto 2', 'Adjunto 3'])
  })

  it('con nombre: conserva el nombre saneado, también sin autor (lo sube quien reporta)', async () => {
    subido(P1)
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] })
    expect(r).toEqual({ ok: true, modo: 'con_nombre', id: CASO_NUEVO })
    expect(doble.de('rrhh_caso_documentos', 'insert')[0]!.payload).toMatchObject({
      caso_id: CASO_NUEVO, nombre: 'foto_de_Ana.jpg', subido_por: 'quien_reporta', autor_employee_id: null,
    })
  })

  it('los adjuntos se registran después de crear el caso', async () => {
    subido(P1)
    doble.rpcRespuesta = { data: null, error: { message: 'x' } }
    await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] })
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
  })

  it('un objeto que no está en el bucket o ya registrado no se guarda, y el caso queda con avisoAdjuntos', async () => {
    // P1 no se subió; P2 ya es de otro caso.
    subido(P2)
    leeRpc(REGISTRADOS, [{ storage_path: P2 }])
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1), adjunto(P2)] })
    expect(r).toEqual({ ok: true, modo: 'con_nombre', id: CASO_NUEVO, avisoAdjuntos: NO_GUARDADO })
    expect(rpcsQueEscriben()).toHaveLength(1)
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
    // El ya registrado es de otro caso: jamás se borra.
    expect(almacen.borrados).toEqual([P1])
    // I2: los paths van en el cuerpo de un rpc, nunca en una URL (storage_path=in.(...)).
    expect(doble.rpcs.filter(r => r.nombre === REGISTRADOS).map(r => r.params)).toEqual([{ p_paths: [P1, P2] }])
    expect(doble.de('rrhh_caso_documentos', 'select')).toEqual([])
  })

  it('uno malo no tumba a los buenos', async () => {
    subido(P1); subido(P3)
    const r = await reportarCaso({ ...ANONIMA, adjuntos: [adjunto(P1), adjunto(P2), adjunto(P3)] })
    expect(r).toMatchObject({ ok: true, modo: 'anonimo', avisoAdjuntos: NO_GUARDADO })
    expect(doble.de('rrhh_caso_documentos', 'insert').map(a => (a.payload as { storage_path: string }).storage_path))
      .toEqual([P1, P3])
  })

  it('un objeto con otro tamaño o tipo que lo declarado no se guarda y se borra del bucket', async () => {
    subido(P1, 999)
    subido(P2, 1000, 'application/pdf')
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1), adjunto(P2)] })
    expect(r).toMatchObject({ ok: true, avisoAdjuntos: NO_GUARDADO })
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
    expect([...almacen.borrados].sort()).toEqual([P1, P2])
  })

  it('si no se puede saber qué está registrado, no se guarda ni se borra nada', async () => {
    subido(P1)
    doble.rpcPorNombre.set(REGISTRADOS, { data: null, error: { message: 'boom colab2@prueba.local' } })
    const r = await reportarCaso({ ...ANONIMA, adjuntos: [adjunto(P1)] })
    expect(r).toMatchObject({ ok: true, modo: 'anonimo', avisoAdjuntos: NO_GUARDADO })
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
    expect(almacen.borrados).toEqual([])
    expect(consola.mock.calls).toEqual([['[casos] falló: adjuntar']])
  })

  it('si el bucket no responde al verificar, no se guarda (y se intenta borrar) y su error no sale', async () => {
    subido(P1)
    almacen.errorListado = { message: 'storage caído colab2@prueba.local' }
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] })
    expect(r).toEqual({ ok: true, modo: 'con_nombre', id: CASO_NUEVO, avisoAdjuntos: NO_GUARDADO })
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
    expect(almacen.borrados).toEqual([P1])
    expect(JSON.stringify(consola.mock.calls)).not.toContain('caído')
  })

  it('si la base no guarda el documento: el caso queda, se avisa y el objeto no se borra', async () => {
    subido(P1)
    doble.escrituras.set('rrhh_caso_documentos', { data: null, error: { message: 'Failing row contains (colab2@prueba.local)' } })
    const r = await reportarCaso({ ...ANONIMA, adjuntos: [adjunto(P1)] })
    if (!r.ok || r.modo !== 'anonimo') throw new Error('el caso tenía que quedar')
    expect(r.avisoAdjuntos).toBe(NO_GUARDADO)
    expect(r.codigo).toMatch(/^[0-9A-Z]{5}-/)
    expect(almacen.borrados).toEqual([])
    expect(JSON.stringify(consola.mock.calls)).not.toContain('colab2')
  })

  it('más de 3 adjuntos se rechaza antes de crear el caso', async () => {
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1), adjunto(P2), adjunto(P3), adjunto(P4)] })
    expect(r).toEqual({ ok: false, error: 'Puedes adjuntar hasta 3 archivos' })
    expect(rpcsQueEscriben()).toEqual([])
    expect(doble.de('rrhh_caso_documentos', 'insert')).toEqual([])
  })

  it('un adjunto fuera de casos/<uuid> se rechaza antes de crear el caso', async () => {
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(`${YO}/x-foto.jpg`)] })
    expect(r).toEqual({ ok: false, error: 'El adjunto no es válido' })
    expect(doble.rpcs).toEqual([])
  })

  it('si el caso no se crea, lo que se subió para él se borra (sin huérfanos)', async () => {
    subido(P1); subido(P2)
    doble.rpcRespuesta = { data: null, error: { message: 'x' } }
    expect(await reportarCaso({ ...ANONIMA, adjuntos: [adjunto(P1), adjunto(P2)] }))
      .toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    expect([...almacen.borrados].sort()).toEqual([P1, P2])
    expect(consola.mock.calls).toEqual([['[casos] falló: reportar']])
  })

  it('un rechazo antes de crear el caso también borra lo subido, pero nunca un objeto ya registrado', async () => {
    subido(P1); subido(P2)
    leeRpc(REGISTRADOS, [{ storage_path: P2 }])
    expect(await reportarCaso({ ...ENTRADA, involucrados: [{ employeeId: ROSA }], adjuntos: [adjunto(P1), adjunto(P2)] }))
      .toEqual({ ok: false, error: 'Una de las personas involucradas no es válida' })
    expect(almacen.borrados).toEqual([P1])
    // Una entrada inválida (aquí, 4 adjuntos) también se limpia, con los paths que tienen forma de adjunto.
    almacen.borrados = []
    leeRpc(REGISTRADOS, [])
    await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1), adjunto(P2), adjunto(P3), adjunto('casos/../otro')] })
    expect([...almacen.borrados].sort()).toEqual([P1, P2, P3])
  })

  it('un reporte fallido intenta borrar como mucho 10 objetos', async () => {
    const muchos = Array.from({ length: 12 }, (_, i) => adjunto(`casos/b${i.toString(16)}b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1`))
    await reportarCaso({ ...ENTRADA, adjuntos: muchos })
    expect(almacen.borrados).toHaveLength(10)
  })

  it('si Storage no borra, solo queda la etapa en el registro y el caso queda', async () => {
    subido(P1, 999)
    almacen.errorBorrado = { message: 'no se pudo colab2@prueba.local' }
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] })
    expect(r).toEqual({ ok: true, modo: 'con_nombre', id: CASO_NUEVO, avisoAdjuntos: NO_GUARDADO })
    expect(consola.mock.calls).toEqual([['[casos] falló: adjuntar']])
  })

  it('una respuesta inesperada al registrar no tumba el caso: se avisa y solo queda la etapa', async () => {
    subido(P1)
    leeRpc(REGISTRADOS, 'rara')
    const r = await reportarCaso({ ...ANONIMA, adjuntos: [adjunto(P1)] })
    expect(r).toMatchObject({ ok: true, modo: 'anonimo', avisoAdjuntos: NO_GUARDADO })
    expect(consola.mock.calls).toEqual([['[casos] falló: adjuntar']])
  })

  it('una respuesta inesperada al limpiar un reporte fallido no cambia su error', async () => {
    subido(P1)
    doble.rpcRespuesta = { data: null, error: { message: 'x' } }
    leeRpc(REGISTRADOS, 'rara')
    expect(await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] }))
      .toEqual({ ok: false, error: 'No se pudo registrar el caso, inténtalo de nuevo' })
    expect(consola.mock.calls).toEqual([['[casos] falló: adjuntar'], ['[casos] falló: reportar']])
  })

  it('sin sesión o sin ficha no se borra nada', async () => {
    subido(P1)
    m.falloGuard = new m.ErrorRrhh('no_autenticado', 'x')
    await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] })
    m.falloGuard = null
    m.employeeId = null
    await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] })
    expect(almacen.borrados).toEqual([])
  })

  it('si no se puede saber qué está registrado, un caso fallido no borra nada', async () => {
    subido(P1)
    doble.rpcRespuesta = { data: null, error: { message: 'x' } }
    doble.rpcPorNombre.set(REGISTRADOS, { data: null, error: { message: 'x' } })
    await reportarCaso({ ...ENTRADA, adjuntos: [adjunto(P1)] })
    expect(almacen.borrados).toEqual([])
    expect(consola.mock.calls).toEqual([['[casos] falló: adjuntar'], ['[casos] falló: reportar']])
  })

  it('sin adjuntos no se toca Storage ni rrhh_caso_documentos', async () => {
    await reportarCaso(ENTRADA)
    expect(doble.de('rrhh_caso_documentos')).toEqual([])
    expect(doble.rpcs.map(r => r.nombre)).not.toContain(REGISTRADOS)
    expect(almacen.listados).toEqual([])
  })
})

describe('adjuntos-server', () => {
  const RRHH = 'abababab-abab-4bab-8bab-abababababab'
  beforeEach(() => {
    almacen.reiniciar()
    almacen.listarSubidas = true
  })

  it('rutaAdjuntoCaso: casos/<uuid>, y nada que no sea un uuid v4', () => {
    expect(rutaAdjuntoCaso('b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1')).toBe(P1)
    expect(() => rutaAdjuntoCaso('foto.jpg')).toThrow()
    expect(() => rutaAdjuntoCaso('b1b1b1b1-b1b1-1b1b-8b1b-b1b1b1b1b1b1')).toThrow()
  })

  it('lo que sube RRHH lleva su autor', async () => {
    subido(P1)
    expect(await registrarAdjuntos(CASO_NUEVO, [adjunto(P1)], 'rrhh', { conNombre: true, autor: RRHH.toUpperCase() }))
      .toEqual({ guardados: 1, fallidos: 0 })
    expect(doble.de('rrhh_caso_documentos', 'insert')[0]!.payload)
      .toMatchObject({ subido_por: 'rrhh', autor_employee_id: RRHH, nombre: 'foto_de_Ana.jpg' })
  })

  it('autor y subido_por tienen que cuadrar, y el caso tiene que ser un uuid: si no, nada se escribe', async () => {
    subido(P1)
    expect(await registrarAdjuntos(CASO_NUEVO, [adjunto(P1)], 'rrhh', { conNombre: true, autor: null }))
      .toEqual({ guardados: 0, fallidos: 1 })
    expect(await registrarAdjuntos(CASO_NUEVO, [adjunto(P1)], 'quien_reporta', { conNombre: false, autor: YO }))
      .toEqual({ guardados: 0, fallidos: 1 })
    expect(await registrarAdjuntos('no-es-uuid', [adjunto(P1)], 'quien_reporta', { conNombre: false, autor: null }))
      .toEqual({ guardados: 0, fallidos: 1 })
    expect(doble.anotaciones).toEqual([])
    expect(doble.rpcs).toEqual([])
    expect(almacen.listados).toEqual([])
  })

  it('un adjunto mal formado o repetido no se guarda, y los demás sí', async () => {
    subido(P1); subido(P2)
    const r = await registrarAdjuntos(CASO_NUEVO, [
      adjunto(P1), adjunto(P1), adjunto(P2, 'a.exe', 'application/x-msdownload'), adjunto(P2, 'a.pdf', 'application/pdf', 0),
    ], 'quien_reporta', { conNombre: false, autor: null })
    expect(r).toEqual({ guardados: 1, fallidos: 3 })
    expect(doble.de('rrhh_caso_documentos', 'insert')).toHaveLength(1)
    expect(almacen.listados).toHaveLength(1)
  })

  it('sin adjuntos no lee nada', async () => {
    expect(await registrarAdjuntos(CASO_NUEVO, [], 'quien_reporta', { conNombre: false, autor: null }))
      .toEqual({ guardados: 0, fallidos: 0 })
    expect(doble.anotaciones).toEqual([])
    expect(doble.rpcs).toEqual([])
  })
})

// ── Opciones del formulario ─────────────────────────────────────────────────────
describe('opcionesDeReporte', () => {
  it('las personas de mi empresa, sin mí, y si se puede reportar anónimo', async () => {
    const r = await opcionesDeReporte()
    if (!r.ok) throw new Error(r.error)
    expect(r.anonimoPermitido).toBe(true)
    expect(r.personas.map(p => p.id)).not.toContain(YO)
    expect(r.personas.map(p => p.id)).not.toContain(ROSA)
    expect(r.personas).toContainEqual({ id: BETO, nombre: 'Beto Mejía' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('con 4 activos el anónimo no se ofrece', async () => {
    doble.colas.set('employees', [
      { data: PADRON, error: null }, { data: PADRON.slice(0, 4), error: null }, { data: PADRON, error: null },
    ])
    const r = await opcionesDeReporte()
    expect(r).toMatchObject({ ok: true, anonimoPermitido: false })
  })

  it('las personas que no están activas no se ofrecen', async () => {
    lee('employees', [...PADRON, persona('b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', E1, 'Ida', 'Ya', 'inactive')])
    const r = await opcionesDeReporte()
    if (!r.ok) throw new Error(r.error)
    expect(r.personas.map(p => p.nombre)).not.toContain('Ida Ya')
  })

  it('sin ficha no hay opciones', async () => {
    m.employeeId = null
    expect(await opcionesDeReporte()).toEqual(NO_HAY_FICHA)
  })
})

// ── Lo que ve quien reportó con nombre ──────────────────────────────────────────
function ctx(): ContextoCasos {
  return { email: CORREO, employeeId: YO, ambito: ambitoVarias([E1, E2]), empresas: [E1, E2], adminRrhhExplicito: false }
}

describe('lecturas de quien reporta', () => {
  beforeEach(() => {
    lee('rrhh_casos', [
      caso(MIO, { reportado: YO, estado: 'en_atencion' }),
      caso(AJENO, { reportado: BETO }),
      caso(ANONIMO, { hash: HASH_BUENO }),
    ])
    // Aunque la función filtra en la base, el doble devuelve todo: el código vuelve a filtrar.
    leeRpc(MENSAJES, [
      mensaje(MIO, 3, 'de_quien_reporta', 'Gracias'),
      mensaje(MIO, 1, 'a_quien_reporta', 'Hola, te escuchamos', BETO),
      mensaje(MIO, 2, 'nota_interna', 'Nota secreta', BETO),
      mensaje(AJENO, 1, 'a_quien_reporta', 'De otro caso', BETO),
    ])
  })

  it('getMiCaso de un caso ajeno o anónimo es null; el propio no trae notas internas ni autores', async () => {
    expect(await getMiCaso(ctx(), AJENO)).toBeNull()
    expect(await getMiCaso(ctx(), ANONIMO)).toBeNull()
    expect(await getMiCaso(ctx(), 'no-es-uuid')).toBeNull()
    const mio = await getMiCaso(ctx(), MIO)
    expect(mio).toEqual({
      tipo: 'queja', estado: 'en_atencion', creadoDia: '2026-10-20', puedeResponder: true,
      mensajes: [
        { n: 1, de: 'rrhh', texto: 'Hola, te escuchamos', dia: '2026-10-21' },
        { n: 3, de: 'tu', texto: 'Gracias', dia: '2026-10-21' },
      ],
    })
    expect(JSON.stringify(mio)).not.toContain(BETO)
    // I2: los mensajes se leen por rpc (el id del caso va en el cuerpo, no en una URL).
    expect(doble.de('rrhh_caso_mensajes')).toEqual([])
    expect(doble.rpcs.filter(r => r.nombre === MENSAJES).map(r => r.params)).toEqual([{ p_caso: MIO }])
  })

  it('sin ficha no hay casos propios', async () => {
    expect(await getMiCaso({ ...ctx(), employeeId: null }, MIO)).toBeNull()
    expect(await getMisCasos({ ...ctx(), employeeId: null })).toEqual([])
  })

  it('un caso propio de una empresa fuera del ámbito no se ve', async () => {
    lee('rrhh_casos', [caso(MIO, { reportado: YO, empresa: E3 })])
    expect(await getMiCaso(ctx(), MIO)).toBeNull()
    expect(await getMisCasos(ctx())).toEqual([])
  })

  it('puedeResponder solo en nuevo y en atención', async () => {
    for (const [estado, puede] of [['nuevo', true], ['en_atencion', true], ['resuelto', false], ['archivado', false]] as const) {
      lee('rrhh_casos', [caso(MIO, { reportado: YO, estado })])
      expect((await getMiCaso(ctx(), MIO))?.puedeResponder).toBe(puede)
    }
  })

  it('getMisCasos: solo los míos con nombre, del más nuevo al más viejo', async () => {
    const OTRO_MIO = '8b8b8b8b-8b8b-4b8b-8b8b-8b8b8b8b8b8b'
    lee('rrhh_casos', [
      caso(MIO, { reportado: YO, dia: '2026-10-01', actualizado: '2026-10-05' }),
      caso(AJENO, { reportado: BETO }),
      caso(ANONIMO, { hash: HASH_BUENO }),
      caso(OTRO_MIO, { reportado: YO, dia: '2026-10-10', estado: 'resuelto' }),
    ])
    expect(await getMisCasos(ctx())).toEqual([
      { id: OTRO_MIO, tipo: 'queja', estado: 'resuelto', creadoDia: '2026-10-10', actualizadoDia: '2026-10-21' },
      { id: MIO, tipo: 'queja', estado: 'nuevo', creadoDia: '2026-10-01', actualizadoDia: '2026-10-05' },
    ])
    expect(doble.de('rrhh_casos')[0]!.filtros).toContain(`eq:reportado_por_employee_id=${YO}`)
  })
})

describe('responderMiCaso', () => {
  beforeEach(() => {
    lee('rrhh_casos', [caso(MIO, { reportado: YO, estado: 'en_atencion' }), caso(AJENO, { reportado: BETO })])
    doble.rpcRespuesta = { data: 'm1', error: null }
  })

  it('escribe de_quien_reporta sin autor por rrhh_casos_mensaje', async () => {
    expect(await responderMiCaso(MIO, '  Tengo algo más  ')).toEqual({ ok: true })
    expect(rpcsQueEscriben()).toEqual([{
      nombre: 'rrhh_casos_mensaje',
      params: { p_caso: MIO, p_tipo: 'de_quien_reporta', p_texto: 'Tengo algo más', p_autor: null },
    }])
    expect(m.revalidatePath).toHaveBeenCalledWith(RUTA_CASOS)
  })

  it('responderMiCaso en un caso resuelto se rechaza; en uno ajeno da CASO_NO_EXISTE', async () => {
    expect(await responderMiCaso(AJENO, 'Hola')).toEqual(CASO_NO_EXISTE)
    expect(await responderMiCaso('no-es-uuid', 'Hola')).toEqual(CASO_NO_EXISTE)
    lee('rrhh_casos', [caso(MIO, { reportado: YO, estado: 'resuelto' })])
    expect(await responderMiCaso(MIO, 'Hola'))
      .toEqual({ ok: false, error: 'Este caso ya está cerrado: no se puede responder' })
    expect(rpcsQueEscriben()).toEqual([])
  })

  it('sin ficha da CASO_NO_EXISTE', async () => {
    m.employeeId = null
    expect(await responderMiCaso(MIO, 'Hola')).toEqual(CASO_NO_EXISTE)
  })

  it('un texto vacío no se envía', async () => {
    expect(await responderMiCaso(MIO, '   ')).toEqual({ ok: false, error: 'Escribe un mensaje' })
    expect(doble.rpcs).toEqual([])
  })

  it('el error de la base (no existe / cerrado) sale como uno solo y genérico', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'rrhh_casos_mensaje: el caso está cerrado' } }
    expect(await responderMiCaso(MIO, 'Hola')).toEqual({ ok: false, error: 'No se pudo enviar tu mensaje, inténtalo de nuevo' })
    expect(consola.mock.calls).toEqual([['[casos] falló: responder']])
  })
})

// ── Seguimiento por código ──────────────────────────────────────────────────────
describe('consultarPorCodigo', () => {
  beforeEach(() => {
    // El doble no filtra por hash: devuelve también el caso con nombre, y el código lo descarta.
    leeRpc(POR_CODIGO, [caso(ANONIMO, { hash: HASH_BUENO, estado: 'en_atencion' }), caso(MIO, { reportado: YO })])
    leeRpc(MENSAJES, [
      mensaje(ANONIMO, 1, 'a_quien_reporta', 'Te leemos', BETO),
      mensaje(ANONIMO, 2, 'nota_interna', 'Interna', BETO),
    ])
    doble.rpcRespuesta = { data: 1, error: null }
  })

  it('consultar con un código equivocado cuenta un fallido; el acierto no deja rastro', async () => {
    leeRpc(POR_CODIGO, [])
    expect(await consultarPorCodigo('XXXXX-XXXXX-XXXXX-XXXXX')).toEqual(CODIGO_MALO)
    expect(rpcsQueEscriben()).toEqual([{ nombre: 'rrhh_caso_intento_fallido', params: { p_clave: CLAVE } }])
    doble.reiniciar()
    lecturasRpcVacias()
    leeRpc(POR_CODIGO, [caso(ANONIMO, { hash: HASH_BUENO, estado: 'en_atencion' })])
    leeRpc(MENSAJES, [mensaje(ANONIMO, 1, 'a_quien_reporta', 'Te leemos', BETO)])
    const r = await consultarPorCodigo(' abcde fghjk-mnpqr stvwx ')
    expect(r).toEqual({
      ok: true,
      caso: {
        tipo: 'queja', estado: 'en_atencion', creadoDia: '2026-10-20', puedeResponder: true,
        mensajes: [{ n: 1, de: 'rrhh', texto: 'Te leemos', dia: '2026-10-21' }],
      },
    })
    expect(rpcsQueEscriben()).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('las notas internas no salen por el código', async () => {
    const r = await consultarPorCodigo(BUENO)
    expect(JSON.stringify(r)).not.toContain('Interna')
  })

  it('el código busca su hash por rpc (POST): ni el hash ni el id del caso van en una URL', async () => {
    await consultarPorCodigo(BUENO)
    expect(doble.rpcs.filter(r => r.nombre === POR_CODIGO).map(r => r.params)).toEqual([{ p_hash: HASH_BUENO }])
    expect(doble.rpcs.filter(r => r.nombre === MENSAJES).map(r => r.params)).toEqual([{ p_caso: ANONIMO }])
    expect(JSON.stringify(doble.rpcs)).not.toContain(normalizarCodigo(BUENO)!)
    expect(doble.de('rrhh_casos')).toEqual([])
    expect(doble.de('rrhh_caso_mensajes')).toEqual([])
    for (const valor of [HASH_BUENO, ANONIMO, normalizarCodigo(BUENO)!])
      expect(JSON.stringify(doble.peticiones), valor).not.toContain(valor)
  })

  it('código mal formado y código sin caso dan el mismo mensaje', async () => {
    leeRpc(POR_CODIGO, [])
    expect(await consultarPorCodigo('no es un código')).toEqual(CODIGO_MALO)
    expect(await consultarPorCodigo(12 as unknown as string)).toEqual(CODIGO_MALO)
    expect(await consultarPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ')).toEqual(CODIGO_MALO)
    expect(rpcsQueEscriben().map(r => r.nombre)).toEqual([
      'rrhh_caso_intento_fallido', 'rrhh_caso_intento_fallido', 'rrhh_caso_intento_fallido',
    ])
    // El mal formado ni siquiera consulta: solo el que tiene forma de código busca su hash.
    expect(doble.rpcs.filter(r => r.nombre === POR_CODIGO)).toHaveLength(1)
  })

  it('un caso con nombre no se abre por código', async () => {
    leeRpc(POR_CODIGO, [caso(MIO, { reportado: YO })])
    expect(await consultarPorCodigo(BUENO)).toEqual(CODIGO_MALO)
    // Aunque una fila trajera las dos cosas (la base no lo deja), con ficha no es un caso anónimo.
    leeRpc(POR_CODIGO, [caso(MIO, { reportado: YO, hash: HASH_BUENO })])
    expect(await consultarPorCodigo(BUENO)).toEqual(CODIGO_MALO)
  })

  it('un caso anónimo de una empresa fuera de las tuyas no se abre por código', async () => {
    leeRpc(POR_CODIGO, [caso(ANONIMO, { hash: HASH_BUENO, empresa: E3 })])
    expect(await consultarPorCodigo(BUENO)).toEqual(CODIGO_MALO)
  })

  it('una fila con otro hash no se toma aunque la base la devuelva (el hash se vuelve a comparar)', async () => {
    leeRpc(POR_CODIGO, [caso(ANONIMO, { hash: 'f'.repeat(64) })])
    expect(await consultarPorCodigo(BUENO)).toEqual(CODIGO_MALO)
  })

  it('si la lectura por código falla o trae algo raro: genérico, sin su texto', async () => {
    doble.rpcPorNombre.set(POR_CODIGO, { data: null, error: { message: 'boom colab2@prueba.local' } })
    expect(await consultarPorCodigo(BUENO)).toEqual(SIN_COMPROBAR)
    leeRpc(POR_CODIGO, 'raro')
    expect(await consultarPorCodigo(BUENO)).toEqual(SIN_COMPROBAR)
    leeRpc(POR_CODIGO, [caso(ANONIMO, { hash: HASH_BUENO })])
    leeRpc(MENSAJES, { n: 1 })
    expect(await consultarPorCodigo(BUENO)).toEqual(SIN_COMPROBAR)
    expect(JSON.stringify(consola.mock.calls)).not.toContain('colab2')
  })

  it('con 10 fallidos hoy ya no se consulta la base de casos', async () => {
    lee('rrhh_caso_intentos', [{ clave: CLAVE, dia: '2026-10-21', fallidos: 10 }])
    expect(await consultarPorCodigo(BUENO)).toEqual(DEMASIADOS)
    expect(doble.de('rrhh_casos')).toEqual([])
    expect(doble.rpcs).toEqual([])
    expect(doble.de('rrhh_caso_intentos')[0]!.filtros).toContain(`eq:clave=${CLAVE}`)
  })

  it('9 fallidos hoy todavía deja probar; 10 de otro día u otra clave no cuentan', async () => {
    lee('rrhh_caso_intentos', [{ clave: CLAVE, dia: '2026-10-21', fallidos: 9 }])
    expect(await consultarPorCodigo(BUENO)).toMatchObject({ ok: true })
    lee('rrhh_caso_intentos', [
      { clave: CLAVE, dia: '2026-10-20', fallidos: 10 },
      { clave: 'f'.repeat(64), dia: '2026-10-21', fallidos: 10 },
    ])
    expect(await consultarPorCodigo(BUENO)).toMatchObject({ ok: true })
  })

  it('sin AUTH_SECRET falla cerrado', async () => {
    vi.stubEnv('AUTH_SECRET', '')
    expect(await consultarPorCodigo(BUENO)).toEqual(SIN_COMPROBAR)
    expect(await responderPorCodigo(BUENO, 'Hola')).toEqual(SIN_COMPROBAR)
    expect(doble.anotaciones).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('si no se puede contar el fallido, no se dice nada del código', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'boom' } }
    expect(await consultarPorCodigo('XXXXX-XXXXX-XXXXX-XXXXX')).toEqual(SIN_COMPROBAR)
    expect(consola.mock.calls).toEqual([['[casos] falló: seguimiento']])
  })

  it('si no se pueden leer los intentos, falla cerrado', async () => {
    doble.lecturas.set('rrhh_caso_intentos', { data: null, error: { message: 'boom' } })
    expect(await consultarPorCodigo(BUENO)).toEqual(SIN_COMPROBAR)
    expect(doble.de('rrhh_casos')).toEqual([])
  })

  it('el guard se traduce', async () => {
    m.falloGuard = new m.ErrorRrhh('sin_acceso', 'x')
    expect(await consultarPorCodigo(BUENO)).toEqual({ ok: false, error: 'No tienes acceso a Recursos Humanos' })
  })
})

describe('responderPorCodigo', () => {
  beforeEach(() => {
    leeRpc(POR_CODIGO, [caso(ANONIMO, { hash: HASH_BUENO, estado: 'nuevo' })])
    doble.rpcRespuesta = { data: 'm1', error: null }
  })

  it('responderPorCodigo escribe de_quien_reporta sin autor', async () => {
    expect(await responderPorCodigo(BUENO, 'Algo más')).toEqual({ ok: true })
    expect(doble.rpcs.at(-1)).toMatchObject({
      nombre: 'rrhh_casos_mensaje', params: { p_caso: ANONIMO, p_tipo: 'de_quien_reporta', p_autor: null, p_texto: 'Algo más' },
    })
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('un código equivocado cuenta un fallido y no escribe', async () => {
    doble.rpcRespuesta = { data: 1, error: null }
    leeRpc(POR_CODIGO, [])
    expect(await responderPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ', 'Hola')).toEqual(CODIGO_MALO)
    expect(rpcsQueEscriben().map(r => r.nombre)).toEqual(['rrhh_caso_intento_fallido'])
  })

  it('con 10 fallidos hoy no responde', async () => {
    lee('rrhh_caso_intentos', [{ clave: CLAVE, dia: '2026-10-21', fallidos: 10 }])
    expect(await responderPorCodigo(BUENO, 'Hola')).toEqual(DEMASIADOS)
    expect(doble.rpcs).toEqual([])
  })

  it('un caso cerrado no se responde', async () => {
    leeRpc(POR_CODIGO, [caso(ANONIMO, { hash: HASH_BUENO, estado: 'resuelto' })])
    expect(await responderPorCodigo(BUENO, 'Hola'))
      .toEqual({ ok: false, error: 'Este caso ya está cerrado: no se puede responder' })
    expect(rpcsQueEscriben()).toEqual([])
  })

  it('un texto vacío no gasta un intento', async () => {
    expect(await responderPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ', ' ')).toEqual({ ok: false, error: 'Escribe un mensaje' })
    expect(doble.rpcs).toEqual([])
  })

  it('si no se puede contar un código equivocado, falla cerrado y no escribe', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'boom' } }
    leeRpc(POR_CODIGO, [])
    expect(await responderPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ', 'Hola')).toEqual(SIN_COMPROBAR)
    expect(rpcsQueEscriben().map(r => r.nombre)).toEqual(['rrhh_caso_intento_fallido'])
    expect(consola.mock.calls).toEqual([['[casos] falló: seguimiento']])
  })

  it('el error de la base sale genérico', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'rrhh_casos_mensaje: el caso no existe' } }
    expect(await responderPorCodigo(BUENO, 'Hola')).toEqual({ ok: false, error: 'No se pudo enviar tu mensaje, inténtalo de nuevo' })
  })
})

// ── La forma del archivo ────────────────────────────────────────────────────────
describe('casos-actions.ts', () => {
  it('casos-actions.ts solo exporta funciones async', () => {
    const fuente = readFileSync(join(__dirname, 'casos-actions.ts'), 'utf8')
    const lineas = fuente
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(/\r?\n/)
      .map(l => l.replace(/\/\/.*$/, '').trim())
    expect(lineas[0]).toBe("'use server'")
    const exports = lineas.filter(l => /^export\b/.test(l))
    expect(exports.length).toBeGreaterThanOrEqual(5)
    for (const l of exports) expect(l).toMatch(/^export (async function \w+|type \w+)/)
  })
})
