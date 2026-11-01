import { describe, it, expect, beforeEach } from 'vitest'
import { almacen, doble, supabaseFalso } from './doble-supabase'
import { doble as dobleDelPulse } from '../pulse/doble-supabase'

/** El doble es de tests, pero otros tests se fían de él: lo que modela se fija acá. */

const sb = supabaseFalso
const BUCKET = 'rrhh-documentos'

beforeEach(() => {
  doble.reiniciar()
  almacen.reiniciar()
})

describe('las tablas son las del doble del Pulse', () => {
  it('es el mismo registro: una lectura anotada acá se ve en el del Pulse', async () => {
    expect(doble).toBe(dobleDelPulse)
    doble.lecturas.set('rrhh_tramites', { data: [{ id: 'a' }], error: null })
    const r = (await sb.from('rrhh_tramites').select('id').eq('id', 'a')) as { data: unknown }
    expect(r.data).toEqual([{ id: 'a' }])
    expect(dobleDelPulse.de('rrhh_tramites', 'select')[0]!.filtros).toEqual(['eq:id=a'])
  })

  it('conserva el rpc', async () => {
    doble.rpcRespuesta = { data: '2026-0001', error: null }
    expect(await sb.rpc('rrhh_tramite_siguiente_numero', { p_empresa_id: 'e' })).toEqual({ data: '2026-0001', error: null })
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_tramite_siguiente_numero', params: { p_empresa_id: 'e' } }])
  })

  it('un rpc con respuesta propia por nombre; los demás, la de rpcRespuesta', async () => {
    doble.rpcRespuesta = { data: 'general', error: null }
    doble.rpcPorNombre.set('leer_algo', { data: [{ id: 'a' }], error: null })
    expect(await sb.rpc('leer_algo', {})).toEqual({ data: [{ id: 'a' }], error: null })
    expect(await sb.rpc('escribir_algo', {})).toEqual({ data: 'general', error: null })
    doble.reiniciar()
    expect(doble.rpcPorNombre.size).toBe(0)
  })

  it('peticiones: tablas, rpc y Storage en el orden en que salen, con lo que va en la URL y sin cuerpos', async () => {
    await sb.from('employees').select('id,empresa_id').eq('id', 'yo').order('id')
    await sb.from('employees').select('id', { count: 'exact', head: true }).eq('status', 'active')
    await sb.rpc('crear', { p_secreto: 'cuerpo' })
    await sb.from('docs').insert({ secreto: 'cuerpo' })
    await sb.from('docs').update({ secreto: 'cuerpo' }).eq('id', 'd')
    await sb.storage.from(BUCKET).createSignedUploadUrl('casos/x')
    await sb.storage.from(BUCKET).upload('casos/x', new Uint8Array([1]))
    await sb.storage.from(BUCKET).list('casos', { search: 'x' })
    await sb.storage.from(BUCKET).remove(['casos/x'])
    await sb.storage.from(BUCKET).createSignedUrl('casos/x', 60)
    expect(doble.peticiones).toEqual([
      'GET employees id,empresa_id eq:id=yo',
      'HEAD employees id eq:status=active',
      'POST rpc/crear',
      'POST docs',
      'PATCH docs eq:id=d',
      `POST storage/upload/sign/${BUCKET}/casos/x`,
      `PUT storage/${BUCKET}/casos/x`,
      `POST storage/list/${BUCKET}`,
      `DELETE storage/${BUCKET}`,
      `POST storage/sign/${BUCKET}/casos/x`,
    ])
    expect(JSON.stringify(doble.peticiones)).not.toContain('cuerpo')
    doble.reiniciar()
    expect(doble.peticiones).toEqual([])
  })
})

describe('Storage', () => {
  it('upload anota bucket, path, tamaño y opciones', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    expect(await sb.storage.from(BUCKET).upload('a/b.pdf', bytes, { contentType: 'application/pdf', upsert: false }))
      .toEqual({ data: { path: 'a/b.pdf' }, error: null })
    expect(almacen.subidas).toEqual([
      { bucket: BUCKET, path: 'a/b.pdf', bytes, tamano: 3, contentType: 'application/pdf', upsert: false },
    ])
  })

  it('remove, createSignedUrl y createSignedUploadUrl anotan lo que se pidió', async () => {
    expect(await sb.storage.from(BUCKET).remove(['a/b.pdf'])).toEqual({ data: [], error: null })
    expect(await sb.storage.from(BUCKET).createSignedUrl('a/b.pdf', 60))
      .toEqual({ data: { signedUrl: 'https://firmada.test/a/b.pdf' }, error: null })
    expect(await sb.storage.from(BUCKET).createSignedUploadUrl('a/c.pdf'))
      .toEqual({ data: { signedUrl: 'https://subida.test/a/c.pdf', token: 'tok', path: 'a/c.pdf' }, error: null })
    expect(almacen.borrados).toEqual(['a/b.pdf'])
    // Sin el bucket a propósito: los tests de las acciones comparan `firmadas` con toEqual.
    expect(almacen.firmadas).toEqual([{ path: 'a/b.pdf', segundos: 60, opciones: undefined }])
    expect(almacen.urlsDeSubida).toEqual([{ bucket: BUCKET, path: 'a/c.pdf', opciones: undefined }])
  })

  it('anota las opciones de las URL firmadas', async () => {
    await sb.storage.from(BUCKET).createSignedUrl('a/b.pdf', 60, { download: 'b.pdf' })
    await sb.storage.from(BUCKET).createSignedUploadUrl('a/c.pdf', { upsert: true })
    await sb.storage.from(BUCKET).createSignedUploadUrl('a/d.pdf')
    expect(almacen.firmadas).toStrictEqual([{ path: 'a/b.pdf', segundos: 60, opciones: { download: 'b.pdf' } }])
    expect(almacen.urlsDeSubida).toStrictEqual([
      { bucket: BUCKET, path: 'a/c.pdf', opciones: { upsert: true } },
      { bucket: BUCKET, path: 'a/d.pdf', opciones: undefined },
    ])
  })

  it('list devuelve el listado cargado y anota la carpeta y la búsqueda', async () => {
    almacen.listado = [{ name: 'b.pdf', metadata: { size: 10, mimetype: 'application/pdf' } }]
    expect(await sb.storage.from(BUCKET).list('a', { search: 'b.pdf' }))
      .toEqual({ data: almacen.listado, error: null })
    expect(almacen.listados).toEqual([{ bucket: BUCKET, carpeta: 'a', search: 'b.pdf' }])
  })

  it('cada operación puede fallar, y una que falla no anota el efecto', async () => {
    const error = { message: 'storage caído' }
    almacen.errorSubida = error
    almacen.errorBorrado = error
    almacen.errorFirmada = error
    almacen.errorUrlSubida = error
    almacen.errorListado = error
    const b = sb.storage.from(BUCKET)
    expect(await b.upload('x', new Uint8Array(1))).toEqual({ data: null, error })
    expect(await b.remove(['x'])).toEqual({ data: null, error })
    expect(await b.createSignedUrl('x', 60)).toEqual({ data: null, error })
    expect(await b.createSignedUploadUrl('x')).toEqual({ data: null, error })
    expect(await b.list('a')).toEqual({ data: null, error })
    expect([almacen.subidas, almacen.borrados, almacen.firmadas, almacen.urlsDeSubida]).toEqual([[], [], [], []])
  })

  it('reiniciar deja todo vacío y sin fallas', async () => {
    almacen.errorSubida = { message: 'x' }
    almacen.errorListado = { message: 'x' }
    almacen.listado = [{ name: 'b', metadata: { size: 1, mimetype: 'application/pdf' } }]
    await sb.storage.from(BUCKET).remove(['x'])
    almacen.reiniciar()
    expect(almacen.borrados).toEqual([])
    expect(almacen.listado).toEqual([])
    expect(almacen.errorSubida).toBeNull()
    expect(almacen.errorListado).toBeNull()
  })
})
