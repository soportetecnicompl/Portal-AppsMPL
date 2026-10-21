import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ambitoUna } from '@/lib/empresas/ambito'
import { doble } from '../tramites/doble-supabase'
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
  consultarPorCodigo, opcionesDeReporte, reportarCaso, responderMiCaso, responderPorCodigo,
} = await import('./casos-actions')
const { getMiCaso, getMisCasos } = await import('./casos-server')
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
const lee = (tabla: string, data: unknown[]) => doble.lecturas.set(tabla, { data, error: null })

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
    expect(doble.rpcs).toHaveLength(1)
    expect(doble.rpcs[0]).toEqual({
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
    const p = doble.rpcs[0]!.params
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

  it('con nombre no cuenta a las personas de la empresa', async () => {
    doble.colas.set('employees', [{ data: PADRON, error: null }, { data: PADRON.slice(0, 1), error: null }])
    expect(await reportarCaso({ ...ENTRADA, involucrados: [] })).toMatchObject({ ok: true, modo: 'con_nombre' })
    expect(doble.de('employees').some(a => a.opciones?.head)).toBe(false)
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
    expect(doble.rpcs).toEqual([])
  })

  it('la empresa del caso es la de la ficha aunque la franja muestre otra', async () => {
    lee('employees', [persona(YO, E2), persona(ROSA, E2), ...PADRON.slice(1)])
    const r = await reportarCaso({ ...ENTRADA, involucrados: [{ employeeId: ROSA }] })
    expect(r).toMatchObject({ ok: true })
    expect(doble.rpcs[0]!.params.p_empresa).toBe(E2)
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

  it('los adjuntos todavía no se guardan: el caso queda y se avisa', async () => {
    const adjunto = { path: 'casos/b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1', nombre: 'a.pdf', tipoMime: 'application/pdf', bytes: 10 }
    const r = await reportarCaso({ ...ENTRADA, adjuntos: [adjunto] })
    expect(r).toEqual({
      ok: true, modo: 'con_nombre', id: CASO_NUEVO,
      avisoAdjuntos: 'El caso quedó registrado, pero no se pudo guardar uno de los archivos',
    })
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
    lee('rrhh_caso_mensajes', [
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
    for (const a of doble.de('rrhh_caso_mensajes')) expect(a.columnas).not.toContain('autor')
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
    expect(doble.rpcs).toEqual([{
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
    expect(doble.rpcs).toEqual([])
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
    lee('rrhh_casos', [caso(ANONIMO, { hash: HASH_BUENO, estado: 'en_atencion' }), caso(MIO, { reportado: YO })])
    lee('rrhh_caso_mensajes', [
      mensaje(ANONIMO, 1, 'a_quien_reporta', 'Te leemos', BETO),
      mensaje(ANONIMO, 2, 'nota_interna', 'Interna', BETO),
    ])
    doble.rpcRespuesta = { data: 1, error: null }
  })

  it('consultar con un código equivocado cuenta un fallido; el acierto no deja rastro', async () => {
    expect(await consultarPorCodigo('XXXXX-XXXXX-XXXXX-XXXXX')).toEqual(CODIGO_MALO)
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_caso_intento_fallido', params: { p_clave: CLAVE } }])
    doble.reiniciar()
    lee('rrhh_casos', [caso(ANONIMO, { hash: HASH_BUENO, estado: 'en_atencion' })])
    lee('rrhh_caso_mensajes', [mensaje(ANONIMO, 1, 'a_quien_reporta', 'Te leemos', BETO)])
    const r = await consultarPorCodigo(' abcde fghjk-mnpqr stvwx ')
    expect(r).toEqual({
      ok: true,
      caso: {
        tipo: 'queja', estado: 'en_atencion', creadoDia: '2026-10-20', puedeResponder: true,
        mensajes: [{ n: 1, de: 'rrhh', texto: 'Te leemos', dia: '2026-10-21' }],
      },
    })
    expect(doble.rpcs).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('las notas internas no salen por el código', async () => {
    const r = await consultarPorCodigo(BUENO)
    expect(JSON.stringify(r)).not.toContain('Interna')
  })

  it('el código busca su hash, nunca el código en claro', async () => {
    await consultarPorCodigo(BUENO)
    const lectura = JSON.stringify(doble.de('rrhh_casos'))
    expect(lectura).toContain(HASH_BUENO)
    expect(lectura).not.toContain(normalizarCodigo(BUENO)!)
  })

  it('código mal formado y código sin caso dan el mismo mensaje', async () => {
    expect(await consultarPorCodigo('no es un código')).toEqual(CODIGO_MALO)
    expect(await consultarPorCodigo(12 as unknown as string)).toEqual(CODIGO_MALO)
    expect(await consultarPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ')).toEqual(CODIGO_MALO)
    expect(doble.rpcs.map(r => r.nombre)).toEqual([
      'rrhh_caso_intento_fallido', 'rrhh_caso_intento_fallido', 'rrhh_caso_intento_fallido',
    ])
  })

  it('un caso con nombre no se abre por código', async () => {
    lee('rrhh_casos', [caso(MIO, { reportado: YO })])
    expect(await consultarPorCodigo(BUENO)).toEqual(CODIGO_MALO)
    // Aunque una fila trajera las dos cosas (la base no lo deja), con ficha no es un caso anónimo.
    lee('rrhh_casos', [caso(MIO, { reportado: YO, hash: HASH_BUENO })])
    expect(await consultarPorCodigo(BUENO)).toEqual(CODIGO_MALO)
  })

  it('un caso anónimo de una empresa fuera de las tuyas no se abre por código', async () => {
    lee('rrhh_casos', [caso(ANONIMO, { hash: HASH_BUENO, empresa: E3 })])
    expect(await consultarPorCodigo(BUENO)).toEqual(CODIGO_MALO)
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
    lee('rrhh_casos', [caso(ANONIMO, { hash: HASH_BUENO, estado: 'nuevo' })])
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
    expect(await responderPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ', 'Hola')).toEqual(CODIGO_MALO)
    expect(doble.rpcs.map(r => r.nombre)).toEqual(['rrhh_caso_intento_fallido'])
  })

  it('con 10 fallidos hoy no responde', async () => {
    lee('rrhh_caso_intentos', [{ clave: CLAVE, dia: '2026-10-21', fallidos: 10 }])
    expect(await responderPorCodigo(BUENO, 'Hola')).toEqual(DEMASIADOS)
    expect(doble.rpcs).toEqual([])
  })

  it('un caso cerrado no se responde', async () => {
    lee('rrhh_casos', [caso(ANONIMO, { hash: HASH_BUENO, estado: 'resuelto' })])
    expect(await responderPorCodigo(BUENO, 'Hola'))
      .toEqual({ ok: false, error: 'Este caso ya está cerrado: no se puede responder' })
    expect(doble.rpcs).toEqual([])
  })

  it('un texto vacío no gasta un intento', async () => {
    expect(await responderPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ', ' ')).toEqual({ ok: false, error: 'Escribe un mensaje' })
    expect(doble.rpcs).toEqual([])
  })

  it('si no se puede contar un código equivocado, falla cerrado y no escribe', async () => {
    doble.rpcRespuesta = { data: null, error: { message: 'boom' } }
    expect(await responderPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ', 'Hola')).toEqual(SIN_COMPROBAR)
    expect(doble.rpcs.map(r => r.nombre)).toEqual(['rrhh_caso_intento_fallido'])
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
