import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { almacen, doble } from '../tramites/doble-supabase'

/**
 * Review Focus 1: un reporte anónimo, de punta a punta (reportar, probar un código malo, consultar
 * con el bueno y responder), no deja al reportante en NADA de lo que la app escribe, llama, sube o
 * registra. Las lecturas no cuentan: la sesión se usa para autorizar y para tomar la empresa de la
 * ficha, y eso no queda guardado.
 */

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  /** Lo que el código programó con `after()`: se ejecuta todo antes de afirmar. */
  programados: [] as (() => unknown)[],
  /** Cada `revalidatePath` (ruta y tipo): entra en el rastro. */
  revalidados: [] as unknown[][],
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../tramites/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/auth', () => ({ auth: async () => null }))
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => ({
    email: 'Colab2@Prueba.local', perms: {}, alcance: { tipo: 'propio' }, ambito: ambitoUna(E1),
    empresas: [{ id: E1, nombre: 'MPL' }], puedeVerConsolidado: false,
  }),
  miColaboradorId: async () => YO,
  getAristasMando: async () => [],
}))
vi.mock('@/lib/portal-admin/queries', () => ({
  getPortalUserByEmail: async () => ({ email: 'colab2@prueba.local', active: true, is_super_admin: false, access: [] }),
}))
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => { m.revalidados.push(args) } }))
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { m.programados.push(fn) } }))
vi.mock('@/lib/fechas', () => ({ fechaEnHonduras: () => '2026-10-21' }))

const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'
const YO = '11111111-1111-4111-8111-111111111111'
const BETO = '44444444-4444-4444-8444-444444444444'
const CASO = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a'

const { consultarPorCodigo, crearUrlAdjuntoCaso, reportarCaso, responderPorCodigo } = await import('./casos-actions')
const { supabaseFalso } = await import('../tramites/doble-supabase')

/** El nombre del archivo trae justo lo que no debe quedar en ningún lado: el nombre y una hora. */
const ARCHIVO = { nombre: 'Colaborador Dos Prueba 2026-10-21 08:15.jpg', tipoMime: 'image/jpeg', bytes: 4 }
let subida: { path: string; url: string } | null = null

const persona = (id: string, nombre: string, apellido: string) => ({
  id, empresa_id: E1, first_name: nombre, last_name: apellido, status: 'active', email: `${id}@x.hn`,
})
const logs: unknown[][] = []
const espias: ReturnType<typeof vi.spyOn>[] = []
const respuestas: unknown[] = []
let programadosEnElRecorrido = -1
let peticionesDelRecorrido: string[] = []
let hashDelRecorrido = ''

beforeAll(async () => {
  for (const nivel of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    espias.push(vi.spyOn(console, nivel).mockImplementation((...args: unknown[]) => { logs.push([nivel, ...args]) }))
  }
  vi.stubEnv('AUTH_SECRET', 'secreto-de-prueba')
  doble.reiniciar()
  almacen.reiniciar()
  doble.lecturas.set('employees', {
    data: [
      persona(YO, 'Colaborador Dos', 'Prueba'), persona(BETO, 'Beto', 'Mejía'),
      persona('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', 'Uno', 'X'), persona('a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2', 'Dos', 'X'),
      persona('a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3', 'Tres', 'X'),
    ],
    error: null,
  })

  // El adjunto: la URL de subida, y el PUT de los bytes que hace el navegador (aquí, directo al doble).
  const url = await crearUrlAdjuntoCaso(ARCHIVO.nombre, ARCHIVO.tipoMime, ARCHIVO.bytes)
  if (!url.ok) throw new Error('no se pudo pedir la URL de subida')
  subida = url
  await supabaseFalso.storage.from('rrhh-documentos').upload(url.path, new Uint8Array([1, 2, 3, 4]), { contentType: 'image/jpeg' })
  almacen.listarSubidas = true

  doble.rpcRespuesta = { data: CASO, error: null }
  doble.rpcPorNombre.set('rrhh_caso_documentos_registrados', { data: [], error: null })
  doble.rpcPorNombre.set('rrhh_fichas_de_empresa', doble.lecturas.get('employees')!)
  const reporte = await reportarCaso({
    tipo: 'acoso', descripcion: 'Me pasó algo que prefiero contar sin mi nombre.', fechaHechos: null,
    involucrados: [{ employeeId: BETO }], anonimo: true, adjuntos: [{ path: url.path, ...ARCHIVO }],
  })
  respuestas.push(reporte)
  if (!reporte.ok || reporte.modo !== 'anonimo') throw new Error('el reporte anónimo no se registró')
  const hash = doble.rpcs.find(r => r.nombre === 'rrhh_casos_crear')!.params.p_codigo_hash

  doble.rpcPorNombre.set('rrhh_casos_por_codigo', {
    data: [{
      id: CASO, empresa_id: E1, tipo: 'acoso', estado: 'nuevo', creado_dia: '2026-10-21',
      reportado_por_employee_id: null, codigo_hash: hash,
    }],
    error: null,
  })
  doble.rpcPorNombre.set('rrhh_caso_mensajes_para_reportante', { data: [], error: null })
  doble.rpcRespuesta = { data: 1, error: null }
  respuestas.push(await consultarPorCodigo('ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ'))
  respuestas.push(await consultarPorCodigo(reporte.codigo))
  doble.rpcRespuesta = { data: 'm1', error: null }
  respuestas.push(await responderPorCodigo(reporte.codigo, 'Quiero agregar un detalle.'))
  // Lo que se hubiera programado para después de responder también corre, y su rastro se inspecciona.
  programadosEnElRecorrido = m.programados.length
  for (const fn of m.programados) await fn()
  peticionesDelRecorrido = [...doble.peticiones]
  hashDelRecorrido = String(hash)
})

afterAll(() => {
  for (const e of espias) e.mockRestore()
  vi.unstubAllEnvs()
})

describe('el recorrido anónimo', () => {
  it('el recorrido funcionó de punta a punta', () => {
    expect(respuestas.map(r => (r as { ok: boolean }).ok)).toEqual([true, false, true, true])
    expect(doble.rpcs.map(r => r.nombre)).toEqual([
      'rrhh_fichas_de_empresa', 'rrhh_casos_crear', 'rrhh_caso_documentos_registrados',
      'rrhh_casos_por_codigo', 'rrhh_caso_intento_fallido',
      'rrhh_casos_por_codigo', 'rrhh_caso_mensajes_para_reportante',
      'rrhh_casos_por_codigo', 'rrhh_caso_mensajes_para_reportante', 'rrhh_casos_mensaje',
    ])
  })

  it('anonimato: ninguna escritura, rpc, subida ni log lleva al reportante', () => {
    const rastro = JSON.stringify({ e: doble.escriturasHechas(), r: doble.rpcs, s: almacen, l: logs, v: m.revalidados })
    for (const dato of [YO, 'colab2@prueba.local', 'Colab2@Prueba.local', 'Colaborador Dos', 'Prueba', '08:15']) {
      expect(rastro).not.toContain(dato)
    }
  })

  it('el adjunto: objeto casos/<uuid> sin metadata, y su fila sin nombre original, autor ni hora', () => {
    if (!subida) throw new Error('no hubo subida')
    expect((respuestas[0] as Record<string, unknown>).avisoAdjuntos).toBeUndefined()
    expect(subida.path).toMatch(/^casos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(almacen.urlsDeSubida).toStrictEqual([{ bucket: 'rrhh-documentos', path: subida.path, opciones: undefined }])
    // El regex de arriba ya deja solo el uuid (sin fecha ni hora); esto cubre el nombre y la persona.
    for (const dato of [YO, 'colab2', 'Colaborador', 'Prueba', '.jpg', ':']) {
      expect(subida.path.slice('casos/'.length)).not.toContain(dato)
    }
    expect(subida.url).toBe(`https://subida.test/${subida.path}`)
    const filas = doble.de('rrhh_caso_documentos', 'insert')
    expect(filas.map(f => f.payload)).toStrictEqual([{
      caso_id: CASO, storage_path: subida.path, nombre: 'Adjunto 1', tipo_mime: 'image/jpeg', tamano_bytes: 4,
      subido_por: 'quien_reporta', autor_employee_id: null,
    }])
  })

  it('el recorrido anónimo no programa nada para después ni revalida rutas', () => {
    expect(programadosEnElRecorrido).toBe(0)
    expect(m.revalidados).toEqual([])
  })

  it('ninguna fila que escribe la app lleva una hora', () => {
    for (const a of doble.escriturasHechas()) {
      for (const [k, v] of Object.entries((a.payload ?? {}) as object)) {
        expect(k).not.toMatch(/_(el|at|hora)$/)
        expect(JSON.stringify(v)).not.toMatch(/\d{2}:\d{2}/)
      }
    }
    for (const r of doble.rpcs) {
      for (const [k, v] of Object.entries(r.params)) {
        expect(k).not.toMatch(/_(el|at|hora)$/)
        expect(JSON.stringify(v)).not.toMatch(/\d{2}:\d{2}/)
      }
    }
  })

  it('reportar anónimo no escribe rrhh_notificaciones: el aviso espera la corrida diaria', () => {
    expect(doble.de('rrhh_notificaciones', 'insert')).toEqual([])
    expect(doble.de('rrhh_notificaciones')).toEqual([])
  })

  it('nada pasa por la bitácora general', () => {
    for (const tabla of ['activity_log', 'rrhh_movimientos']) expect(doble.de(tabla)).toEqual([])
  })

  it('I2: ninguna URL de la API de datos lleva el hash, el id del caso ni el path del adjunto', () => {
    if (!subida) throw new Error('no hubo subida')
    // La firma y el PUT de Storage sí llevan el path (límite del Ruling 20, en el encabezado de la migración).
    const api = peticionesDelRecorrido.filter(p => !p.includes(' storage/'))
    expect(api.length).toBeGreaterThan(0)
    // Ni el involucrado: la validación de fichas va por rpc (la ficha de la sesión, YO, sí se lee por GET).
    for (const valor of [hashDelRecorrido, CASO, BETO, subida.path, subida.path.slice('casos/'.length)])
      expect(JSON.stringify(api), valor).not.toContain(valor)
  })
})

// ── I2: con nombre o anónimo, la misma secuencia de peticiones ──────────────────────
// Va al final: reinicia el doble, y lo de arriba ya leyó el rastro del recorrido.
describe('I2: reportar con nombre y anónimo hacen las mismas peticiones', () => {
  const ADJUNTO = 'casos/c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1'

  async function reportar(anonimo: boolean): Promise<string[]> {
    doble.reiniciar()
    almacen.reiniciar()
    doble.lecturas.set('employees', {
      data: [
        persona(YO, 'Colaborador Dos', 'Prueba'), persona(BETO, 'Beto', 'Mejía'),
        persona('a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', 'Uno', 'X'), persona('a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2', 'Dos', 'X'),
        persona('a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3', 'Tres', 'X'),
      ],
      error: null,
    })
    doble.rpcRespuesta = { data: CASO, error: null }
    doble.rpcPorNombre.set('rrhh_caso_documentos_registrados', { data: [], error: null })
    doble.rpcPorNombre.set('rrhh_fichas_de_empresa', doble.lecturas.get('employees')!)
    almacen.subidas.push({ bucket: 'rrhh-documentos', path: ADJUNTO, bytes: new Uint8Array(4), tamano: 4, contentType: 'image/jpeg', upsert: undefined })
    almacen.listarSubidas = true
    const r = await reportarCaso({
      tipo: 'acoso', descripcion: 'Me pasó algo que quiero contar a Recursos Humanos.', fechaHechos: null,
      involucrados: [{ employeeId: BETO }], anonimo, adjuntos: [{ path: ADJUNTO, ...ARCHIVO }],
    })
    expect(r).toMatchObject({ ok: true, modo: anonimo ? 'anonimo' : 'con_nombre' })
    expect(doble.de('rrhh_caso_documentos', 'insert')).toHaveLength(1)
    return [...doble.peticiones]
  }

  it('la secuencia (método y URL, sin cuerpos) es idéntica, conteo de personas incluido', async () => {
    const conNombre = await reportar(false)
    const anonimo = await reportar(true)
    expect(anonimo).toEqual(conNombre)
    expect(conNombre.filter(p => p.startsWith('HEAD employees'))).toHaveLength(1)
    expect(conNombre).toContain('POST rpc/rrhh_casos_crear')
    // Los involucrados se validan por rpc: ningún GET lleva sus ids.
    expect(conNombre).toContain('POST rpc/rrhh_fichas_de_empresa')
    expect(conNombre.filter(p => p.startsWith('GET ') && (p.includes('in:id=') || p.includes(BETO)))).toEqual([])
  })
})
