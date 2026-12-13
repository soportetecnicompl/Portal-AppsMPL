import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { PDFDocument } from 'pdf-lib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generarToken } from './token'

/**
 * La firma pública por token. Endpoint SIN sesión: lo que se prueba es sobre todo lo que NO debe
 * pasar (un enlace malo, un doble envío, una entrada hostil) y que el «no» sea siempre el mismo.
 *
 * El doble de Supabase es con ESTADO (a diferencia del compartido, que ignora los filtros): hace
 * cumplir las claves únicas de `rrhh_firmas` y de Storage con `upsert: false`, que es justo lo que
 * decide quién gana cuando dos envíos llegan a la vez.
 */

const EMPRESA = 'emp-mpl'
const ANA = '11111111-1111-4111-8111-111111111111'
const SOLICITUD = '33333333-3333-4333-8333-333333333333'
const TAREA = '44444444-4444-4444-8444-444444444444'
const RUTA_COPIA = `plantillas/${EMPRESA}/copia-de-la-solicitud.pdf`

type Fila = Record<string, unknown>
const bd = vi.hoisted(() => ({
  filas: {} as Record<string, Record<string, unknown>[]>,
  objetos: new Map<string, Uint8Array>(),
  /** Todo lo que se escribió, en orden: `insert:tabla`, `update:tabla`, `put:bucket/path`, `del:bucket/path`. */
  escrituras: [] as string[],
  cuenta: 0,
  claves: [] as string[],
  falla: { firmas: false, firmasAmbigua: false, documentos: false, solicitud: false, subidaDocumentos: false },
  firmadas: [] as { bucket: string; path: string; seg: number }[],
}))

vi.mock('@/lib/supabase/server', () => {
  class Builder {
    private op: 'select' | 'insert' | 'update' = 'select'
    private payload: Fila = {}
    private filtros: [string, unknown][] = []
    constructor(private readonly tabla: string) {}
    select() { return this }
    insert(p: Fila) { this.op = 'insert'; this.payload = p; return this }
    update(p: Fila) { this.op = 'update'; this.payload = p; return this }
    eq(c: string, v: unknown) { this.filtros.push([c, v]); return this }
    is(c: string, v: unknown) { this.filtros.push([c, v]); return this }
    in(c: string, vs: unknown[]) { this.filtros.push([c, vs]); return this }
    private coincide(f: Fila) {
      return this.filtros.every(([c, v]) => (Array.isArray(v) ? v.includes(f[c]) : f[c] === v))
    }
    private run(): { data: Fila[] | null; error: { message: string; code?: string } | null } {
      const filas = (bd.filas[this.tabla] ??= [])
      if (this.op === 'select') return { data: filas.filter(f => this.coincide(f)).map(f => ({ ...f })), error: null }
      if (this.op === 'insert') {
        const unicas: Record<string, string[]> = {
          rrhh_firmas: ['solicitud_id', 'pdf_firmado_path'], rrhh_documentos: ['storage_path'],
        }
        if (this.tabla === 'rrhh_firmas' && bd.falla.firmas) return { data: null, error: { message: 'boom' } }
        if (this.tabla === 'rrhh_firmas' && bd.falla.firmasAmbigua) {
          // La fila SÍ se escribió pero la respuesta se perdió: error ambiguo.
          filas.push({ id: 'rrhh_firmas-1', ...this.payload })
          return { data: null, error: { message: 'fetch failed' } }
        }
        if (this.tabla === 'rrhh_documentos' && bd.falla.documentos) return { data: null, error: { message: 'boom' } }
        for (const col of unicas[this.tabla] ?? []) {
          if (filas.some(f => f[col] === this.payload[col])) {
            return { data: null, error: { message: 'duplicate key', code: '23505' } }
          }
        }
        const fila = { id: `${this.tabla}-${filas.length + 1}`, ...this.payload }
        filas.push(fila)
        bd.escrituras.push(`insert:${this.tabla}`)
        return { data: [{ id: fila.id }], error: null }
      }
      if (this.tabla === 'rrhh_solicitudes_firma' && bd.falla.solicitud) return { data: null, error: { message: 'boom' } }
      const tocadas = filas.filter(f => this.coincide(f))
      for (const f of tocadas) Object.assign(f, this.payload)
      if (tocadas.length) bd.escrituras.push(`update:${this.tabla}`)
      return { data: tocadas.map(f => ({ id: f.id })), error: null }
    }
    maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }) }
    then(ok?: (r: unknown) => unknown, ko?: (e: unknown) => unknown) { return Promise.resolve(this.run()).then(ok, ko) }
  }
  const supabase = {
    from: (t: string) => new Builder(t),
    rpc: async (_n: string, p: { p_ip: string }) => { bd.claves.push(p.p_ip); return { data: ++bd.cuenta, error: null } },
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          await Promise.resolve()
          const b = bd.objetos.get(`${bucket}/${path}`)
          return b ? { data: new Blob([b as BlobPart]), error: null } : { data: null, error: { message: 'Object not found' } }
        },
        upload: async (path: string, bytes: Uint8Array, op?: { upsert?: boolean }) => {
          await Promise.resolve()
          const k = `${bucket}/${path}`
          if (bucket === 'rrhh-documentos' && bd.falla.subidaDocumentos) return { data: null, error: { message: 'boom' } }
          if (bd.objetos.has(k) && !op?.upsert) return { data: null, error: { message: 'The resource already exists' } }
          bd.objetos.set(k, bytes)
          bd.escrituras.push(`put:${k}`)
          return { data: { path }, error: null }
        },
        remove: async (paths: string[]) => {
          for (const p of paths) { bd.objetos.delete(`${bucket}/${p}`); bd.escrituras.push(`del:${bucket}/${p}`) }
          return { data: [], error: null }
        },
        createSignedUrl: async (path: string, seg: number) => {
          bd.firmadas.push({ bucket, path, seg })
          return { data: { signedUrl: `https://firmada.test/${bucket}/${path}` }, error: null }
        },
      }),
    },
  }
  return { getSupabase: () => supabase }
})

const { solicitudPublica, firmarConContexto } = await import('./firmar-server')

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const CTX = { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 (prueba)' }
const futuro = () => new Date(Date.now() + 3 * 86400_000).toISOString()
const pasado = () => new Date(Date.now() - 86400_000).toISOString()
const tabla = (t: string) => (bd.filas[t] ??= [])

// ── Un PNG de firma válido (de verdad: lo valida `validarImagenFirma`) ──
function crc32(buf: Buffer): number {
  let c, crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(tipo: string, datos: Buffer): Buffer {
  const cab = Buffer.alloc(4); cab.writeUInt32BE(datos.length)
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(cuerpo))
  return Buffer.concat([cab, cuerpo, crc])
}
function png(ancho = 40, alto = 20): string {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(ancho, 0); ihdr.writeUInt32BE(alto, 4); ihdr[8] = 8; ihdr[9] = 6
  const crudo = Buffer.alloc(alto * (1 + ancho * 4), 7)
  const b = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(crudo)), chunk('IEND', Buffer.alloc(0)),
  ])
  return 'data:image/png;base64,' + b.toString('base64')
}

async function pdf(paginas = 1): Promise<Uint8Array> {
  const d = await PDFDocument.create()
  for (let i = 0; i < paginas; i++) d.addPage()
  return d.save()
}

let TOKEN = ''
let ORIGINAL: Uint8Array

/** Una solicitud pendiente con su PDF copiado en el bucket; el token en claro queda en TOKEN. */
async function sembrar(extra: Fila = {}, bytes?: Uint8Array) {
  const { token, hash } = generarToken()
  TOKEN = token
  ORIGINAL = bytes ?? (await pdf(2))
  bd.objetos.set(`rrhh-firmas/${RUTA_COPIA}`, ORIGINAL)
  tabla('rrhh_solicitudes_firma').push({
    id: SOLICITUD, empresa_id: EMPRESA, employee_id: ANA, estado: 'pendiente', caduca_el: futuro(),
    token_hash: hash, proceso_tarea_id: TAREA, plantilla_nombre: 'Reglamento interno',
    plantilla_storage_path: RUTA_COPIA, plantilla_sha256: sha(ORIGINAL), plantilla_version: 2, ...extra,
  })
}

beforeEach(() => {
  for (const k of Object.keys(bd.filas)) delete bd.filas[k]
  bd.objetos.clear()
  bd.escrituras.length = 0
  bd.firmadas.length = 0
  bd.cuenta = 0
  bd.claves.length = 0
  bd.falla = { firmas: false, firmasAmbigua: false, documentos: false, solicitud: false, subidaDocumentos: false }
})

const escrita = (nombre = 'Ana Pérez') => ({ metodo: 'escrita' as const, nombre, acepto: true as const })

describe('el «no» es idéntico para cualquier enlace malo', () => {
  const casos: [string, () => Promise<void>][] = [
    ['inexistente', async () => { await sembrar(); TOKEN = generarToken().token }],
    ['con formato basura', async () => { await sembrar(); TOKEN = 'x' }],
    ['vencido por fecha', async () => { await sembrar({ caduca_el: pasado() }) }],
    ['marcado vencido', async () => { await sembrar({ estado: 'vencida' }) }],
    ['ya firmado', async () => { await sembrar({ estado: 'firmada' }) }],
    ['anulado', async () => { await sembrar({ estado: 'anulada' }) }],
  ]
  for (const [nombre, preparar] of casos) {
    it(`${nombre}: obtener y firmar devuelven exactamente { ok: false } y no escriben`, async () => {
      await preparar()
      const o = await solicitudPublica(TOKEN, CTX)
      const f = await firmarConContexto(TOKEN, escrita(), CTX)
      expect(o).toStrictEqual({ ok: false })
      expect(f).toStrictEqual({ ok: false })
      expect(bd.escrituras).toEqual([])
      expect(tabla('rrhh_firmas')).toHaveLength(0)
    })
  }
})

describe('solicitudPublica', () => {
  it('con un enlace vigente da el nombre del documento y una URL firmada de SU copia', async () => {
    await sembrar()
    const r = await solicitudPublica(TOKEN, CTX)
    expect(r).toEqual({ ok: true, nombre: 'Reglamento interno', pdfUrl: `https://firmada.test/rrhh-firmas/${RUTA_COPIA}` })
    expect(bd.firmadas).toEqual([{ bucket: 'rrhh-firmas', path: RUTA_COPIA, seg: expect.any(Number) }])
    expect(bd.firmadas[0].seg).toBeLessThanOrEqual(600)
  })

  it('no filtra nada más que el nombre y la URL', async () => {
    await sembrar()
    const r = await solicitudPublica(TOKEN, CTX)
    expect(Object.keys(r).sort()).toEqual(['nombre', 'ok', 'pdfUrl'])
  })
})

describe('firmarConContexto: la firma válida', () => {
  it('escrita: sella la copia, sube a rrhh-firmas, registra firma, documento y marca firmada', async () => {
    await sembrar()
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toEqual({ ok: true })

    const pdfFirmado = bd.objetos.get(`rrhh-firmas/firmados/${EMPRESA}/${SOLICITUD}.pdf`)
    expect(pdfFirmado).toBeDefined()
    // El sellado agrega una hoja: el firmado tiene una página más que el original.
    expect((await PDFDocument.load(pdfFirmado!)).getPageCount()).toBe(3)

    const [firma] = tabla('rrhh_firmas')
    expect(firma).toMatchObject({
      solicitud_id: SOLICITUD, empresa_id: EMPRESA, metodo: 'escrita', nombre_firmante: 'Ana Pérez',
      sha256_original: sha(ORIGINAL), sha256_firmado: sha(pdfFirmado!), ip: CTX.ip, user_agent: CTX.userAgent,
      pdf_firmado_path: `firmados/${EMPRESA}/${SOLICITUD}.pdf`,
    })
    expect(firma.imagen_firma_path ?? null).toBeNull()

    expect(tabla('rrhh_solicitudes_firma')[0].estado).toBe('firmada')
  })

  it('registra el documento en el expediente: tipo descargo_firmado, con proceso_tarea_id, en un path que el expediente sabe descargar', async () => {
    await sembrar()
    await firmarConContexto(TOKEN, escrita(), CTX)
    const [doc] = tabla('rrhh_documentos')
    expect(doc).toMatchObject({
      employee_id: ANA, empresa_id: EMPRESA, tipo: 'descargo_firmado', proceso_tarea_id: TAREA,
      tipo_mime: 'application/pdf',
    })
    // `obtenerUrlDescarga` firma contra el bucket rrhh-documentos: la copia tiene que estar ahí.
    expect(String(doc.storage_path).startsWith(`${ANA}/`)).toBe(true)
    expect(bd.objetos.has(`rrhh-documentos/${doc.storage_path}`)).toBe(true)
    expect(doc.tamano_bytes).toBe(bd.objetos.get(`rrhh-documentos/${doc.storage_path}`)!.length)
  })

  it('sin tarea de proceso, el documento no lleva proceso_tarea_id', async () => {
    await sembrar({ proceso_tarea_id: null })
    await firmarConContexto(TOKEN, escrita(), CTX)
    expect(tabla('rrhh_documentos')[0]).not.toHaveProperty('proceso_tarea_id')
  })

  it('dibujada: sube también la imagen y la referencia', async () => {
    await sembrar()
    expect(await firmarConContexto(TOKEN, { metodo: 'dibujada', nombre: 'Ana Pérez', imagenPng: png(), acepto: true }, CTX))
      .toEqual({ ok: true })
    const ruta = `firmas/${EMPRESA}/${SOLICITUD}.png`
    expect(bd.objetos.has(`rrhh-firmas/${ruta}`)).toBe(true)
    expect(tabla('rrhh_firmas')[0]).toMatchObject({ metodo: 'dibujada', imagen_firma_path: ruta })
  })

  it('sella el PDF COPIADO en la solicitud aunque la plantilla viva haya cambiado', async () => {
    await sembrar()
    // La plantilla viva se reemplazó: otro objeto, otro contenido. La solicitud no apunta a él.
    const nueva = await pdf(5)
    bd.objetos.set(`rrhh-firmas/plantillas/${EMPRESA}/plantilla-nueva.pdf`, nueva)
    tabla('rrhh_plantillas_firma').push({ id: 'pl', storage_path: `plantillas/${EMPRESA}/plantilla-nueva.pdf`, sha256: sha(nueva) })

    await firmarConContexto(TOKEN, escrita(), CTX)
    const firmado = bd.objetos.get(`rrhh-firmas/firmados/${EMPRESA}/${SOLICITUD}.pdf`)!
    expect((await PDFDocument.load(firmado)).getPageCount()).toBe(3) // 2 de la copia + la hoja
    expect(tabla('rrhh_firmas')[0].sha256_original).toBe(sha(ORIGINAL))
    expect(tabla('rrhh_firmas')[0].sha256_original).not.toBe(sha(nueva))
  })

  it('el enlace es de un solo uso: la segunda vez es el mismo «no»', async () => {
    await sembrar()
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toEqual({ ok: true })
    expect(await firmarConContexto(TOKEN, escrita('Otra Persona'), CTX)).toStrictEqual({ ok: false })
    expect(await solicitudPublica(TOKEN, CTX)).toStrictEqual({ ok: false })
    expect(tabla('rrhh_firmas')).toHaveLength(1)
  })

  it('un PDF cuya huella no coincide con la de la solicitud (alterado en el bucket) no se firma', async () => {
    await sembrar()
    bd.objetos.set(`rrhh-firmas/${RUTA_COPIA}`, await pdf(9))
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toStrictEqual({ ok: false })
    expect(bd.escrituras).toEqual([])
  })

  it('el firmante no elige nada del servidor: ids, empresa e IP salen de la solicitud y del contexto', async () => {
    await sembrar()
    const hostil = { ...escrita(), solicitud_id: 'otra', empresa_id: 'otra-empresa', ip: '6.6.6.6' } as never
    await firmarConContexto(TOKEN, hostil, CTX)
    expect(tabla('rrhh_firmas')[0]).toMatchObject({ solicitud_id: SOLICITUD, empresa_id: EMPRESA, ip: CTX.ip })
  })
})

describe('firmarConContexto: doble envío simultáneo', () => {
  it('dos llamadas en paralelo dejan UNA fila en rrhh_firmas y una sola gana', async () => {
    await sembrar()
    const r = await Promise.all([
      firmarConContexto(TOKEN, escrita('Ana Pérez'), CTX),
      firmarConContexto(TOKEN, escrita('Ana Perez'), CTX),
    ])
    expect(r.filter(x => x.ok)).toHaveLength(1)
    expect(r.filter(x => !x.ok)).toEqual([{ ok: false }])
    expect(tabla('rrhh_firmas')).toHaveLength(1)
    expect(tabla('rrhh_documentos')).toHaveLength(1)
    // El que perdió NO borró lo del que ganó.
    expect(bd.objetos.has(`rrhh-firmas/firmados/${EMPRESA}/${SOLICITUD}.pdf`)).toBe(true)
    expect(bd.escrituras.filter(e => e.startsWith('del:rrhh-firmas/firmados'))).toEqual([])
  })

  it('diez en paralelo: una fila', async () => {
    await sembrar()
    const r = await Promise.all(Array.from({ length: 10 }, () => firmarConContexto(TOKEN, escrita(), { ...CTX, ip: '203.0.113.7' })))
    expect(r.filter(x => x.ok)).toHaveLength(1)
    expect(tabla('rrhh_firmas')).toHaveLength(1)
  })
})

describe('firmarConContexto: entradas inválidas no escriben nada', () => {
  const malas: [string, unknown][] = [
    ['nombre vacío', { ...escrita(), nombre: '' }],
    ['nombre de espacios', { ...escrita(), nombre: '   \t ' }],
    ['nombre larguísimo', { ...escrita(), nombre: 'A'.repeat(500) }],
    ['nombre con caracteres de control', { ...escrita(), nombre: 'Ana\u0000Pérez' }],
    ['nombre que no es texto', { ...escrita(), nombre: 123 }],
    ['acepto false', { ...escrita(), acepto: false }],
    ['acepto "true" (texto)', { ...escrita(), acepto: 'true' }],
    ['sin acepto', { metodo: 'escrita', nombre: 'Ana' }],
    ['método inventado', { ...escrita(), metodo: 'telepatia' }],
    ['dibujada sin imagen', { metodo: 'dibujada', nombre: 'Ana', acepto: true }],
    ['dibujada con imagen que no es PNG', { metodo: 'dibujada', nombre: 'Ana', acepto: true, imagenPng: 'data:image/png;base64,AAAA' }],
    ['dibujada con un data URL de otro tipo', { metodo: 'dibujada', nombre: 'Ana', acepto: true, imagenPng: 'data:text/html;base64,PGI+' }],
    ['datos nulos', null],
  ]
  for (const [nombre, datos] of malas) {
    it(`${nombre}: { ok: false } y cero escrituras`, async () => {
      await sembrar()
      expect(await firmarConContexto(TOKEN, datos as never, CTX)).toStrictEqual({ ok: false })
      expect(bd.escrituras).toEqual([])
      expect(bd.cuenta).toBe(0) // ni siquiera cuenta un intento: se rechaza antes de tocar la base
      expect(tabla('rrhh_firmas')).toHaveLength(0)
    })
  }

  it('el nombre se guarda recortado', async () => {
    await sembrar()
    await firmarConContexto(TOKEN, escrita('  Ana Pérez  '), CTX)
    expect(tabla('rrhh_firmas')[0].nombre_firmante).toBe('Ana Pérez')
  })
})

describe('límite de intentos', () => {
  it('con más de 10 intentos de la misma IP en la ventana, no firma (y un enlace malo sigue siendo «no»)', async () => {
    await sembrar()
    bd.cuenta = 10 // el próximo intento es el 11
    expect(await solicitudPublica('x', CTX)).toStrictEqual({ ok: false })
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toStrictEqual({ ok: false })
    expect(tabla('rrhh_firmas')).toHaveLength(0)
    expect(bd.escrituras).toEqual([])
  })

  it('dentro del tope sí', async () => {
    await sembrar()
    bd.cuenta = 8
    expect((await firmarConContexto(TOKEN, escrita(), CTX)).ok).toBe(true)
  })

  it('abrir la página con un enlace VÁLIDO no gasta intentos', async () => {
    await sembrar()
    for (let i = 0; i < 15; i++) expect((await solicitudPublica(TOKEN, CTX)).ok).toBe(true)
    expect(bd.cuenta).toBe(0)
  })

  it('abrir la página con un enlace que FALLA sí cuenta (frena el adivinar enlaces)', async () => {
    await sembrar()
    await solicitudPublica(generarToken().token, CTX)
    await solicitudPublica('basura', CTX)
    expect(bd.cuenta).toBe(2)
  })

  it('cada envío del formulario cuenta uno', async () => {
    await sembrar()
    await firmarConContexto(TOKEN, escrita(), CTX)
    expect(bd.cuenta).toBe(1)
  })

  it('sin IP no hay cubo compartido: se cuenta por el hash del token (y nunca el token en claro)', async () => {
    await sembrar()
    await firmarConContexto(TOKEN, escrita(), { ip: '', userAgent: '' })
    expect(bd.claves).toHaveLength(1)
    expect(bd.claves[0]).toMatch(/^tok:[0-9a-f]{24}$/)
    expect(bd.claves[0]).not.toContain(TOKEN.slice(0, 10))
    // Otro enlace, otra clave: un enlace con intentos agotados no encierra a los demás.
    await sembrar({ id: 'otra' })
    await firmarConContexto(TOKEN, escrita(), { ip: '', userAgent: '' })
    expect(bd.claves[1]).not.toBe(bd.claves[0])
  })
})

describe('fallos a medias', () => {
  it('si no se puede registrar la firma: { ok: false }, y se borran SOLO los objetos que este envío subió', async () => {
    await sembrar()
    bd.falla.firmas = true
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toStrictEqual({ ok: false })
    expect(tabla('rrhh_firmas')).toHaveLength(0)
    expect(bd.objetos.has(`rrhh-firmas/firmados/${EMPRESA}/${SOLICITUD}.pdf`)).toBe(false)
    expect(tabla('rrhh_solicitudes_firma')[0].estado).toBe('pendiente')
    // Y se puede reintentar: el enlace no quedó quemado.
    bd.falla.firmas = false
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toEqual({ ok: true })
  })

  it('el insert de la firma da error AMBIGUO pero la fila existe: NO se borran los objetos y se sigue como firma registrada', async () => {
    await sembrar()
    bd.falla.firmasAmbigua = true
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toEqual({ ok: true })
    expect(tabla('rrhh_firmas')).toHaveLength(1)
    expect(bd.objetos.has(`rrhh-firmas/firmados/${EMPRESA}/${SOLICITUD}.pdf`)).toBe(true)
    expect(bd.escrituras.filter(e => e.startsWith('del:rrhh-firmas'))).toEqual([])
    expect(tabla('rrhh_solicitudes_firma')[0].estado).toBe('firmada')
  })

  it('firma registrada pero el documento del expediente falla: sigue siendo { ok: true } (la firma es la evidencia) y no se puede firmar de nuevo', async () => {
    await sembrar()
    bd.falla.documentos = true
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toEqual({ ok: true })
    expect(tabla('rrhh_firmas')).toHaveLength(1)
    expect(tabla('rrhh_solicitudes_firma')[0].estado).toBe('firmada')
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toStrictEqual({ ok: false })
    // La copia huérfana del expediente se limpió.
    expect([...bd.objetos.keys()].filter(k => k.startsWith('rrhh-documentos/'))).toEqual([])
  })

  it('firma registrada pero no se pudo marcar la solicitud: { ok: true } y el enlace igual no sirve (la subida del firmado ya existe)', async () => {
    await sembrar()
    bd.falla.solicitud = true
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toEqual({ ok: true })
    expect(tabla('rrhh_firmas')).toHaveLength(1)
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toStrictEqual({ ok: false })
    expect(tabla('rrhh_firmas')).toHaveLength(1)
  })

  it('la copia en el expediente que no sube no impide la firma', async () => {
    await sembrar()
    bd.falla.subidaDocumentos = true
    expect(await firmarConContexto(TOKEN, escrita(), CTX)).toEqual({ ok: true })
    expect(tabla('rrhh_documentos')).toHaveLength(0)
  })
})
