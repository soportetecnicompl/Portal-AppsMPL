import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { almacen, doble } from '@/lib/rrhh/tramites/doble-supabase'
import { hashToken } from './token'

/**
 * Acciones de RRHH del módulo de firma: plantillas, solicitudes y bandeja.
 *
 * El doble de Supabase IGNORA los filtros y los anota: lo que se afirma es sobre la consulta y el
 * payload, no sobre su resultado. Por eso los casos de «otra empresa» se simulan con una lectura
 * vacía (lo que devolvería la base si el filtro de ámbito la dejara sin filas).
 *
 * La propiedad que más importa de este archivo: el token en CLARO no aparece en ningún insert,
 * update ni valor devuelto. Solo existe en el correo que sale.
 */

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const ANA = '11111111-1111-4111-8111-111111111111'
const PLANTILLA = '22222222-2222-4222-8222-222222222222'
const SOLICITUD = '33333333-3333-4333-8333-333333333333'
const TAREA = '44444444-4444-4444-8444-444444444444'
const BASE = 'https://portal.mpl.hn'

const m = vi.hoisted(() => ({
  rol: 'admin_rrhh' as string,
  alcance: 'todos' as 'todos' | 'equipo',
  consolidado: false,
  enviar: undefined as unknown as ReturnType<typeof vi.fn<(c: unknown) => Promise<unknown>>>,
  revalidar: vi.fn(),
  /** Objetos "subidos" al bucket (path -> bytes) que `download` devuelve. */
  objetos: new Map<string, Uint8Array>(),
  /** Con un valor, el próximo INSERT de solicitudes falla con ese código (el UPDATE previo pasa). */
  fallaInsertSolicitud: null as { code?: string } | null,
  /** Cuántos upserts de vínculos de equipos fallan antes de dejar pasar. */
  fallasVinculo: 0,
  /** El doble de `generarPdfDeTexto` (lib/plantillas/aplicar-server). */
  generar: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
}))

vi.mock('@/lib/plantillas/aplicar-server', () => ({
  generarPdfDeTexto: (...a: unknown[]) => m.generar(...a),
}))

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso, doble } = await import('@/lib/rrhh/tramites/doble-supabase')
  // El doble compartido no trae `download` (nadie lo usaba) y responde igual a todas las escrituras
  // de una tabla: se le suma la bajada y un gancho para que SOLO el insert de solicitudes falle.
  const conBajada = {
    ...supabaseFalso,
    from: (tabla: string) => {
      const b = supabaseFalso.from(tabla) as unknown as { insert: (f: unknown) => unknown }
      const insert = b.insert.bind(b)
      b.insert = (fila: unknown) => {
        if (tabla === 'rrhh_solicitudes_firma' && m.fallaInsertSolicitud) {
          doble.escrituras.set(tabla, { data: null, error: { message: 'boom', ...m.fallaInsertSolicitud } as never })
        }
        return insert(fila)
      }
      const up = (b as unknown as { upsert: (f: unknown, o?: unknown) => unknown }).upsert?.bind(b)
      if (up) {
        ;(b as unknown as { upsert: unknown }).upsert = (f: unknown, o?: unknown) => {
          if (tabla === 'rrhh_solicitud_equipos' && m.fallasVinculo > 0) {
            m.fallasVinculo--
            doble.escrituras.set(tabla, { data: null, error: { message: 'boom' } as never })
          } else if (tabla === 'rrhh_solicitud_equipos') {
            doble.escrituras.delete(tabla)
          }
          return up(f, o)
        }
      }
      return b
    },
    storage: {
      from: (bucket: string) => ({
        ...supabaseFalso.storage.from(bucket),
        download: async (path: string) => {
          doble.peticiones.push(`GET storage/${bucket}/${path}`)
          const bytes = m.objetos.get(path)
          if (!bytes) return { data: null, error: { message: 'Object not found' } }
          return { data: new Blob([bytes as BlobPart]), error: null }
        },
      }),
    },
  }
  return { getSupabase: () => conBajada }
})
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => m.revalidar(...a) }))
vi.mock('@/lib/rrhh/guard', async () => {
  const { buildPerms } = await import('@/lib/rrhh/permissions')
  const { alcanceTodos, alcanceEquipo } = await import('@/lib/rrhh/alcance')
  const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn',
      perms: buildPerms(m.rol as never),
      alcance: m.alcance === 'todos' ? alcanceTodos() : alcanceEquipo(['otro-id']),
      ambito: m.consolidado ? ambitoVarias([MPL, AISA]) : ambitoUna(MPL),
    }),
  }
})
vi.mock('@/lib/correo', () => {
  m.enviar = vi.fn(async () => ({ success: true }))
  return { enviarCorreo: (c: unknown) => m.enviar(c) }
})

const {
  crearUrlSubidaPlantilla, registrarPlantillaFirma, crearSolicitudFirma, reenviarSolicitudFirma, anularSolicitudFirma,
  urlDescargaFirmado,
} = await import('./actions')
const { getBandejaFirmas } = await import('./server')
const { ambitoUna } = await import('@/lib/empresas/ambito')
const { alcanceTodos, alcanceEquipo } = await import('@/lib/rrhh/alcance')

const CONSOLIDADO = 'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar'
const FUERA = 'Ese colaborador está fuera de tu alcance'

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const HEX64 = /^[0-9a-f]{64}$/

async function pdfValido(): Promise<Uint8Array> {
  const d = await PDFDocument.create()
  d.addPage()
  return d.save()
}

const futuro = () => new Date(Date.now() + 3 * 86400_000).toISOString()
const pasado = () => new Date(Date.now() - 86400_000).toISOString()

function persona(extra: Record<string, unknown> = {}) {
  return {
    empresa_id: MPL, email: 'ana@mpl.hn', correo_personal: 'ana.perez@gmail.com',
    first_name: 'Ana', last_name: 'Pérez', ...extra,
  }
}

const PLANTILLA_FILA = {
  id: PLANTILLA, nombre: 'Reglamento interno', storage_path: 'plantillas/emp-mpl/abc.pdf',
  sha256: 'a'.repeat(64), version: 2, activa: true,
}

function solicitudFila(extra: Record<string, unknown> = {}) {
  return {
    id: SOLICITUD, employee_id: ANA, empresa_id: MPL, estado: 'pendiente', caduca_el: futuro(),
    token_hash: 'b'.repeat(64), proceso_tarea_id: null,
    plantilla_nombre: 'Reglamento interno', plantilla_storage_path: 'plantillas/emp-mpl/abc.pdf',
    plantilla_sha256: 'a'.repeat(64), plantilla_version: 2, ...extra,
  }
}

function cargar(tabla: string, data: unknown[], error: { message: string; code?: string } | null = null) {
  doble.lecturas.set(tabla, { data, error })
}

/** Posición de una escritura en el orden en que salieron. */
function posicion(tabla: string, op: 'insert' | 'update', cual = 0) {
  const idx = doble.anotaciones
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => a.tabla === tabla && a.op === op)
  return idx[cual]?.i ?? -1
}

/** El enlace y el token del último correo enviado. */
function correoEnviado() {
  const c = m.enviar.mock.calls.at(-1)![0] as { to: string; text: string; html: string }
  const enlace = /https?:\/\/\S+\/firmar\/[\w-]+/.exec(c.text)![0]
  return { correo: c, enlace, token: enlace.slice(enlace.lastIndexOf('/') + 1) }
}

beforeEach(() => {
  m.rol = 'admin_rrhh'
  m.alcance = 'todos'
  m.consolidado = false
  m.objetos.clear()
  m.fallaInsertSolicitud = null
  m.fallasVinculo = 0
  m.revalidar.mockReset()
  m.enviar.mockReset()
  m.enviar.mockResolvedValue({ success: true })
  m.generar.mockReset()
  m.generar.mockResolvedValue({ ok: false, error: 'sin configurar' })
  doble.reiniciar()
  almacen.reiniciar()
  process.env.FIRMA_URL_BASE = BASE
  cargar('employees', [persona()])
  cargar('rrhh_plantillas_firma', [PLANTILLA_FILA])
  cargar('rrhh_solicitudes_firma', [])
})
afterEach(() => {
  delete process.env.FIRMA_URL_BASE
  vi.unstubAllEnvs()
})

// ───────────────────────────── plantillas ─────────────────────────────
const UUID = '55555555-5555-4555-8555-555555555555'
const RUTA = `plantillas/${MPL}/${UUID}.pdf`

/** Deja un objeto "subido" en el bucket del doble, como si el navegador ya hubiera usado la URL firmada. */
function subir(bytes: Uint8Array, path = RUTA) {
  m.objetos.set(path, bytes)
}

/**
 * `registrarPlantillaFirma` lee `rrhh_plantillas_firma` DOS veces, en este orden: si el path ya está
 * registrado, y las versiones anteriores del nombre.
 */
function registro(previas: unknown[] = [], yaRegistrada: unknown[] = []) {
  doble.colas.set('rrhh_plantillas_firma', [
    { data: yaRegistrada, error: null },
    { data: previas, error: null },
  ])
}

const bajadas = () => doble.peticiones.filter(p => p.startsWith('GET storage/'))

describe('crearUrlSubidaPlantilla', () => {
  it('sin canEdit: error, sin URL firmada ni escritura', async () => {
    m.rol = 'auditor'
    expect((await crearUrlSubidaPlantilla('Reglamento')).ok).toBe(false)
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('sin alcance sobre toda la empresa: error', async () => {
    m.alcance = 'equipo'
    expect((await crearUrlSubidaPlantilla('Reglamento')).ok).toBe(false)
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('en consolidado: el motivo, sin firmar nada', async () => {
    m.consolidado = true
    expect(await crearUrlSubidaPlantilla('Reglamento')).toEqual({ ok: false, error: CONSOLIDADO })
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('rechaza un nombre vacío', async () => {
    expect((await crearUrlSubidaPlantilla('   ')).ok).toBe(false)
    expect(almacen.urlsDeSubida).toEqual([])
  })

  it('firma una ruta que decide el servidor, en la carpeta de la empresa y en rrhh-firmas', async () => {
    const r = await crearUrlSubidaPlantilla('Reglamento')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.path).toMatch(/^plantillas\/emp-mpl\/[0-9a-f-]{36}\.pdf$/)
    expect(r.url).toContain(r.path)
    expect(almacen.urlsDeSubida).toEqual([expect.objectContaining({ bucket: 'rrhh-firmas', path: r.path })])
    // Firmar la URL no registra nada: la fila nace recién en `registrarPlantillaFirma`.
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('registrarPlantillaFirma', () => {
  it('no recibe ni hash ni bytes del cliente: solo nombre y ruta', () => {
    expect(registrarPlantillaFirma.length).toBe(2)
  })

  it('sin canEdit, sin alcance o en consolidado: error y el bucket ni se toca', async () => {
    const bytes = await pdfValido()
    subir(bytes)
    registro()
    m.rol = 'auditor'
    expect((await registrarPlantillaFirma('R', RUTA)).ok).toBe(false)
    m.rol = 'admin_rrhh'
    m.alcance = 'equipo'
    expect((await registrarPlantillaFirma('R', RUTA)).ok).toBe(false)
    m.alcance = 'todos'
    m.consolidado = true
    expect(await registrarPlantillaFirma('R', RUTA)).toEqual({ ok: false, error: CONSOLIDADO })
    expect(bajadas()).toEqual([])
    expect(almacen.borrados).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each([
    ['otra empresa', `plantillas/${AISA}/${UUID}.pdf`],
    ['con ..', `plantillas/${MPL}/../${AISA}/${UUID}.pdf`],
    ['nombre que no es uuid', `plantillas/${MPL}/robo.pdf`],
    ['otra carpeta', `documentos/${MPL}/${UUID}.pdf`],
    ['con subcarpeta', `plantillas/${MPL}/${UUID}.pdf/x`],
    ['vacía', ''],
  ])('una ruta que no es de esta empresa (%s) se rechaza sin tocar el bucket', async (_caso, ruta) => {
    const bytes = await pdfValido()
    subir(bytes, ruta)
    registro()
    const r = await registrarPlantillaFirma('R', ruta)
    expect(r.ok).toBe(false)
    expect(bajadas()).toEqual([])
    // No es un objeto nuestro: borrarlo sería borrar el de otra empresa.
    expect(almacen.borrados).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un path que ya es una plantilla registrada se rechaza SIN borrar su objeto', async () => {
    subir(await pdfValido())
    registro([], [{ id: 'ya' }])
    const r = await registrarPlantillaFirma('R', RUTA)
    expect(r.ok).toBe(false)
    expect(almacen.borrados).toEqual([])
    expect(bajadas()).toEqual([])
  })

  it('si el objeto no está en el bucket: error, nada insertado', async () => {
    registro()
    expect((await registrarPlantillaFirma('R', RUTA)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un archivo que no es PDF, uno corrupto, uno vacío y uno de más de 10 MB: error y el objeto se borra', async () => {
    const casos: Uint8Array[] = []
    casos.push(new TextEncoder().encode('hola, no soy un pdf'))
    casos.push(new TextEncoder().encode('%PDF-1.7 esto no se puede abrir'))
    casos.push(new Uint8Array(0))
    const grande = new Uint8Array(10 * 1024 * 1024 + 1)
    grande.set(new TextEncoder().encode('%PDF-'))
    casos.push(grande)

    for (const bytes of casos) {
      almacen.reiniciar()
      doble.reiniciar()
      cargar('employees', [persona()])
      registro()
      subir(bytes)
      expect((await registrarPlantillaFirma('R', RUTA)).ok).toBe(false)
      expect(almacen.borrados, `no se borró el objeto de ${bytes.length} bytes`).toEqual([RUTA])
      expect(doble.de('rrhh_plantillas_firma', 'insert')).toEqual([])
    }
  })

  it('registra con el hash calculado por el servidor, la ruta tal cual y versión 1', async () => {
    const bytes = await pdfValido()
    subir(bytes)
    registro()
    const r = await registrarPlantillaFirma('  Reglamento  ', RUTA)
    expect(r.ok).toBe(true)

    const [alta] = doble.de('rrhh_plantillas_firma', 'insert')
    expect(alta!.payload).toEqual(expect.objectContaining({
      empresa_id: MPL, nombre: 'Reglamento', storage_path: RUTA, sha256: sha(bytes), version: 1, activa: true,
    }))
    // Nada pasó por el servidor como bytes: no hay subida, solo la bajada para mirar el objeto.
    expect(almacen.subidas).toEqual([])
    expect(bajadas()).toHaveLength(1)
    expect(almacen.borrados).toEqual([])
  })

  it('la versión es la mayor anterior del mismo nombre + 1, y desactiva las previas DESPUÉS de insertar', async () => {
    subir(await pdfValido())
    registro([{ id: 'p1', version: 1, activa: false }, { id: 'p2', version: 2, activa: true }])
    const r = await registrarPlantillaFirma('Reglamento', RUTA)
    expect(r.ok && r.version).toBe(3)

    const [alta] = doble.de('rrhh_plantillas_firma', 'insert')
    expect((alta!.payload as { version: number }).version).toBe(3)
    const bajas = doble.de('rrhh_plantillas_firma', 'update')
    expect(bajas).toHaveLength(1)
    expect(bajas[0]!.filtros).toContain('eq:id=p2')
    expect(bajas[0]!.payload).toEqual({ activa: false })
    expect(posicion('rrhh_plantillas_firma', 'insert')).toBeLessThan(posicion('rrhh_plantillas_firma', 'update'))
  })

  it('si falla el insert, el objeto subido se borra', async () => {
    subir(await pdfValido())
    registro()
    doble.escrituras.set('rrhh_plantillas_firma', { data: null, error: { message: 'boom' } })
    expect((await registrarPlantillaFirma('Reglamento', RUTA)).ok).toBe(false)
    expect(almacen.borrados).toEqual([RUTA])
  })

  it('un 23505 (otra petición lo registró a la vez) NO borra: el objeto puede ser el de la otra', async () => {
    subir(await pdfValido())
    registro()
    doble.escrituras.set('rrhh_plantillas_firma', {
      data: null, error: { message: 'duplicate key', code: '23505' } as never,
    })
    const r = await registrarPlantillaFirma('Reglamento', RUTA)
    expect(r.ok).toBe(false)
    expect(almacen.borrados).toEqual([])
  })
})

// ───────────────────────────── crear solicitud ─────────────────────────────
describe('crearSolicitudFirma', () => {
  it('sin canEdit: error y nada escrito ni enviado', async () => {
    m.rol = 'auditor'
    expect((await crearSolicitudFirma(ANA, PLANTILLA)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('en consolidado: el motivo de motivoSinEmpresaActiva', async () => {
    m.consolidado = true
    expect(await crearSolicitudFirma(ANA, PLANTILLA)).toEqual({ ok: false, error: CONSOLIDADO })
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('una persona de otra empresa no pasa', async () => {
    cargar('employees', [])
    expect(await crearSolicitudFirma(ANA, PLANTILLA)).toEqual({ ok: false, error: FUERA })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('sin correo personal: error que lo dice, y nada escrito', async () => {
    cargar('employees', [persona({ correo_personal: null })])
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toContain('correo personal')
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('el correo personal igual al corporativo tampoco sirve', async () => {
    cargar('employees', [persona({ correo_personal: 'ANA@mpl.hn' })])
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('sin FIRMA_URL_BASE falla nombrando la variable, antes de crear nada', async () => {
    delete process.env.FIRMA_URL_BASE
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toContain('FIRMA_URL_BASE')
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it.each(['ftp://portal.mpl.hn', 'portal.mpl.hn', 'javascript:alert(1)', '   '])(
    'una FIRMA_URL_BASE que no es http(s) (%s) falla igual',
    async (valor) => {
      process.env.FIRMA_URL_BASE = valor
      const r = await crearSolicitudFirma(ANA, PLANTILLA)
      expect(r.ok).toBe(false)
      expect((r as { error: string }).error).toContain('FIRMA_URL_BASE')
      expect(doble.escriturasHechas()).toEqual([])
    },
  )

  it('en producción solo https: un http, ni siquiera a localhost, se rechaza antes de crear nada', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    for (const valor of ['http://portal.mpl.hn', 'http://localhost:3000']) {
      process.env.FIRMA_URL_BASE = valor
      const r = await crearSolicitudFirma(ANA, PLANTILLA)
      expect(r.ok).toBe(false)
      expect((r as { error: string }).error).toMatch(/FIRMA_URL_BASE.*https/)
    }
    expect(doble.escriturasHechas()).toEqual([])
    process.env.FIRMA_URL_BASE = BASE
    expect((await crearSolicitudFirma(ANA, PLANTILLA)).ok).toBe(true)
  })

  it('fuera de producción http solo hacia localhost o 127.0.0.1', async () => {
    process.env.FIRMA_URL_BASE = 'http://portal.mpl.hn'
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toContain('FIRMA_URL_BASE')
    expect(doble.escriturasHechas()).toEqual([])

    for (const local of ['http://localhost:3000', 'http://127.0.0.1:3000']) {
      process.env.FIRMA_URL_BASE = local
      expect((await crearSolicitudFirma(ANA, PLANTILLA)).ok).toBe(true)
      expect(correoEnviado().enlace.startsWith(`${local}/firmar/`)).toBe(true)
      doble.reiniciar()
      cargar('employees', [persona()])
      cargar('rrhh_plantillas_firma', [PLANTILLA_FILA])
      cargar('rrhh_solicitudes_firma', [])
    }
  })

  it('la plantilla que no existe o está fuera del ámbito: error', async () => {
    cargar('rrhh_plantillas_firma', [])
    expect((await crearSolicitudFirma(ANA, PLANTILLA)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una plantilla ya reemplazada (inactiva) no se pide', async () => {
    cargar('rrhh_plantillas_firma', [{ ...PLANTILLA_FILA, activa: false }])
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('crea con token_hash, copia la plantilla y manda el correo al correo PERSONAL', async () => {
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(true)

    const [alta] = doble.de('rrhh_solicitudes_firma', 'insert')
    const p = alta!.payload as Record<string, unknown>
    expect(p).toEqual(expect.objectContaining({
      empresa_id: MPL,
      employee_id: ANA,
      estado: 'pendiente',
      plantilla_nombre: 'Reglamento interno',
      plantilla_storage_path: 'plantillas/emp-mpl/abc.pdf',
      plantilla_sha256: 'a'.repeat(64),
      plantilla_version: 2,
      creada_por_email: 'rrhh@mpl.hn',
      proceso_tarea_id: null,
    }))
    expect(p.token_hash).toMatch(HEX64)
    expect(Date.parse(p.caduca_el as string)).toBeGreaterThan(Date.now() + 6 * 86400_000)

    expect(m.enviar).toHaveBeenCalledTimes(1)
    const { correo, enlace, token } = correoEnviado()
    expect(correo.to).toBe('ana.perez@gmail.com')
    expect(enlace.startsWith(`${BASE}/firmar/`)).toBe(true)
    // El hash guardado es el del token que viajó en el correo.
    expect(hashToken(token)).toBe(p.token_hash)
  })

  it('FIRMA_URL_BASE con barra final no duplica la barra', async () => {
    process.env.FIRMA_URL_BASE = `${BASE}///`
    await crearSolicitudFirma(ANA, PLANTILLA)
    expect(correoEnviado().enlace.startsWith(`${BASE}/firmar/`)).toBe(true)
  })

  it('el token en claro no está en ninguna escritura ni en lo que devuelve', async () => {
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    const { token } = correoEnviado()
    expect(token.length).toBeGreaterThan(30)
    expect(JSON.stringify(doble.escriturasHechas())).not.toContain(token)
    expect(JSON.stringify(doble.anotaciones)).not.toContain(token)
    expect(JSON.stringify(r)).not.toContain(token)
  })

  it('una solicitud pendiente VENCIDA por fecha se marca vencida ANTES de insertar la nueva', async () => {
    cargar('rrhh_solicitudes_firma', [{ id: 'viejo', estado: 'pendiente', caduca_el: pasado() }])
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(true)

    const [baja] = doble.de('rrhh_solicitudes_firma', 'update')
    expect(baja!.payload).toEqual({ estado: 'vencida' })
    expect(baja!.filtros).toContain('eq:id=viejo')
    // Solo si sigue pendiente: si alguien la firmó entre la lectura y la escritura, no se pisa.
    expect(baja!.filtros).toContain('eq:estado=pendiente')
    expect(posicion('rrhh_solicitudes_firma', 'update')).toBeLessThan(posicion('rrhh_solicitudes_firma', 'insert'))
  })

  it('una pendiente todavía VIGENTE bloquea: ya hay una solicitud pendiente', async () => {
    cargar('rrhh_solicitudes_firma', [{ id: 'vigente', estado: 'pendiente', caduca_el: futuro() }])
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/pendiente/i)
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('si el índice único salta (23505) por una carrera, el error es amable y no se manda nada', async () => {
    doble.escrituras.set('rrhh_solicitudes_firma', {
      data: null,
      error: { message: 'duplicate key value violates unique constraint "rrhh_solicitudes_firma_una_pendiente_uq"', code: '23505' } as never,
    })
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/ya hay una solicitud pendiente/i)
    expect((r as { error: string }).error).not.toContain('rrhh_solicitudes_firma_una_pendiente_uq')
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('si el correo falla, la fila queda y la acción lo dice y menciona reenviar', async () => {
    m.enviar.mockResolvedValue({ error: 'Resend rechazó el envío: dominio no verificado' })
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r.ok).toBe(false)
    const error = (r as { error: string }).error
    expect(error).toMatch(/reenv/i)
    expect(error).toContain('dominio no verificado')
    expect(doble.de('rrhh_solicitudes_firma', 'insert')).toHaveLength(1)
    // La fila no se borra ni se anula: reenviar emite un token nuevo.
    expect(doble.de('rrhh_solicitudes_firma', 'delete')).toEqual([])
    expect(doble.de('rrhh_solicitudes_firma', 'update')).toEqual([])
    const { token } = correoEnviado()
    expect(error).not.toContain(token)
  })

  it('si el correo falla, el fallo trae el id de la solicitud creada (y sin insert, no)', async () => {
    m.enviar.mockResolvedValue({ error: 'SMTP caído' })
    const r = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(r).toMatchObject({ ok: false, solicitudId: 'nuevo' })

    m.enviar.mockResolvedValue({ success: true })
    m.fallaInsertSolicitud = {}
    const sinFila = await crearSolicitudFirma(ANA, PLANTILLA)
    expect(sinFila.ok).toBe(false)
    expect(sinFila).not.toHaveProperty('solicitudId')
  })

  describe('con tarea de proceso', () => {
    const tarea = (extra: Record<string, unknown> = {}) => ({
      clase: 'firma', plantilla_firma_id: PLANTILLA, proceso: { employee_id: ANA }, ...extra,
    })

    it('una tarea que no es de esta persona, que no es de firma o que no tiene plantilla no sirve', async () => {
      cargar('rrhh_proceso_tareas', [tarea({ proceso: { employee_id: 'otra-persona' } })])
      expect((await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).ok).toBe(false)
      cargar('rrhh_proceso_tareas', [tarea({ clase: 'subida' })])
      expect((await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).ok).toBe(false)
      cargar('rrhh_proceso_tareas', [tarea({ plantilla_firma_id: null })])
      expect((await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).ok).toBe(false)
      cargar('rrhh_proceso_tareas', [])
      expect((await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).ok).toBe(false)
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('una tarea con NOMBRE pero de otra persona o de otra clase tampoco sirve (la persona y la clase se comprueban antes que el nombre)', async () => {
      const error = 'Esa tarea no existe, no es de este colaborador o no pide una firma'
      const conNombre = { plantilla_firma_id: null, plantilla_firma_nombre: 'Reglamento' }
      cargar('rrhh_proceso_tareas', [tarea({ ...conNombre, proceso: { employee_id: 'otra-persona' } })])
      expect(await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).toEqual({ ok: false, error })
      cargar('rrhh_proceso_tareas', [tarea({ ...conNombre, clase: 'subida' })])
      expect(await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).toEqual({ ok: false, error })
      expect(doble.escriturasHechas()).toEqual([])
      expect(m.enviar).not.toHaveBeenCalled()
    })

    it('la tarea de la persona queda ligada a la solicitud', async () => {
      cargar('rrhh_proceso_tareas', [tarea()])
      expect((await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).ok).toBe(true)
      const [alta] = doble.de('rrhh_solicitudes_firma', 'insert')
      expect((alta!.payload as { proceso_tarea_id: string }).proceso_tarea_id).toBe(TAREA)
    })

    it('la tarea manda por su NOMBRE: el plantillaId pasado se ignora aunque sea de otro nombre', async () => {
      cargar('rrhh_proceso_tareas', [tarea({ plantilla_firma_id: null, plantilla_firma_nombre: 'Reglamento' })])
      const propia = { ...PLANTILLA_FILA, id: 'de-mpl', nombre: 'Reglamento', storage_path: 'plantillas/emp-mpl/reg.pdf', sha256: 'e'.repeat(64) }
      doble.colas.set('rrhh_plantillas_firma', [{ data: [propia], error: null }])
      const r = await crearSolicitudFirma(ANA, 'de-otro-nombre', TAREA)
      expect(r.ok).toBe(true)
      const [alta] = doble.de('rrhh_solicitudes_firma', 'insert')
      expect(alta!.payload).toEqual(expect.objectContaining({ plantilla_storage_path: 'plantillas/emp-mpl/reg.pdf' }))
      const [busca] = doble.de('rrhh_plantillas_firma', 'select')
      expect(busca!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${MPL}`, 'eq:nombre=Reglamento', 'eq:activa=true']))
    })

    it('una tarea vieja con solo plantilla_firma_id usa el nombre de esa plantilla', async () => {
      cargar('rrhh_proceso_tareas', [tarea({ plantilla_firma_id: 'de-aisa' })])
      const propia = { ...PLANTILLA_FILA, id: 'de-mpl', storage_path: 'plantillas/emp-mpl/propia.pdf', sha256: 'd'.repeat(64) }
      doble.colas.set('rrhh_plantillas_firma', [
        { data: [{ nombre: 'Reglamento interno' }], error: null }, // nombre del id de la tarea (sin ámbito)
        { data: [propia], error: null }, // la activa de ESE nombre en la empresa de la persona
      ])
      expect((await crearSolicitudFirma(ANA, 'cualquiera', TAREA)).ok).toBe(true)
      const [alta] = doble.de('rrhh_solicitudes_firma', 'insert')
      expect(alta!.payload).toEqual(expect.objectContaining({ plantilla_storage_path: 'plantillas/emp-mpl/propia.pdf' }))
      const [, busca] = doble.de('rrhh_plantillas_firma', 'select')
      expect(busca!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${MPL}`, 'eq:nombre=Reglamento interno', 'eq:activa=true']))
    })

    it('una tarea sin nombre ni id no sirve', async () => {
      cargar('rrhh_proceso_tareas', [tarea({ plantilla_firma_id: null, plantilla_firma_nombre: null })])
      const r = await crearSolicitudFirma(ANA, PLANTILLA, TAREA)
      expect(r).toEqual({ ok: false, error: 'Esa tarea no existe, no es de este colaborador o no pide una firma' })
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('sin plantilla activa con ese nombre en la empresa de la persona: falla cerrado con el mensaje', async () => {
      cargar('rrhh_proceso_tareas', [tarea({ plantilla_firma_id: null, plantilla_firma_nombre: 'Reglamento' })])
      doble.colas.set('rrhh_plantillas_firma', [{ data: [], error: null }])
      const r = await crearSolicitudFirma(ANA, PLANTILLA, TAREA)
      expect(r).toEqual({ ok: false, error: 'No hay una plantilla de firma «Reglamento» en esta empresa' })
      expect(doble.escriturasHechas()).toEqual([])
      expect(m.enviar).not.toHaveBeenCalled()
    })

    it('una tarea ya firmada no se vuelve a pedir', async () => {
      cargar('rrhh_proceso_tareas', [tarea()])
      cargar('rrhh_solicitudes_firma', [solicitudFila({ estado: 'firmada', proceso_tarea_id: TAREA })])
      const r = await crearSolicitudFirma(ANA, PLANTILLA, TAREA)
      expect(r).toEqual({ ok: false, error: 'Esa tarea ya está firmada' })
      expect(doble.escriturasHechas()).toEqual([])
      expect(m.enviar).not.toHaveBeenCalled()
    })

    it('sin tarea, una plantilla inactiva sigue sin pedirse', async () => {
      cargar('rrhh_plantillas_firma', [{ ...PLANTILLA_FILA, activa: false }])
      expect((await crearSolicitudFirma(ANA, PLANTILLA)).ok).toBe(false)
      expect(doble.escriturasHechas()).toEqual([])
    })

    it('una tarea PDF (tipo pdf o sin tipo) no genera nada', async () => {
      cargar('rrhh_proceso_tareas', [tarea({ plantilla_firma_tipo: 'pdf' })])
      expect((await crearSolicitudFirma(ANA, PLANTILLA, TAREA)).ok).toBe(true)
      expect(m.generar).not.toHaveBeenCalled()
    })

    describe('con plantilla de texto', () => {
      const CODIGO = 'libre_acuerdo'
      const RUTA_GEN = `plantillas-aplicadas/${MPL}/${UUID}.pdf`
      const tareaTexto = (extra: Record<string, unknown> = {}) => tarea({
        plantilla_firma_id: null, plantilla_firma_nombre: null,
        plantilla_firma_tipo: 'texto', plantilla_firma_codigo: CODIGO, ...extra,
      })
      const generado = { ok: true, nombre: 'Acuerdo de confidencialidad', version: 4, path: RUTA_GEN, sha256: 'c'.repeat(64) }

      beforeEach(() => {
        cargar('rrhh_proceso_tareas', [tareaTexto()])
        m.generar.mockResolvedValue(generado)
      })

      it('genera el PDF con la empresa de la persona y el código de la tarea, y emite con esa copia y la tarea', async () => {
        const r = await crearSolicitudFirma(ANA, '', TAREA)
        expect(r.ok).toBe(true)
        expect(m.generar).toHaveBeenCalledTimes(1)
        const [ctx, empresa, codigo, quien] = m.generar.mock.calls[0]!
        expect((ctx as { email: string }).email).toBe('rrhh@mpl.hn')
        expect(empresa).toBe(MPL)
        expect(codigo).toBe(CODIGO)
        expect(quien).toEqual(expect.objectContaining({ first_name: 'Ana', last_name: 'Pérez' }))

        const [alta] = doble.de('rrhh_solicitudes_firma', 'insert')
        expect(alta!.payload).toEqual(expect.objectContaining({
          employee_id: ANA, empresa_id: MPL, proceso_tarea_id: TAREA,
          plantilla_nombre: 'Acuerdo de confidencialidad', plantilla_storage_path: RUTA_GEN,
          plantilla_sha256: 'c'.repeat(64), plantilla_version: 4,
        }))
        // La plantilla PDF ni se busca.
        expect(doble.de('rrhh_plantillas_firma', 'select')).toEqual([])
        expect(almacen.borrados).toEqual([])
        expect(correoEnviado().correo.to).toBe('ana.perez@gmail.com')
      })

      it('sin esa plantilla en la empresa: devuelve el error de generarPdfDeTexto, sin emitir', async () => {
        const error = 'No hay una plantilla de texto «Acuerdo de confidencialidad» activa en esta empresa'
        m.generar.mockResolvedValue({ ok: false, error })
        expect(await crearSolicitudFirma(ANA, '', TAREA)).toEqual({ ok: false, error })
        expect(doble.escriturasHechas()).toEqual([])
        expect(almacen.subidas).toEqual([])
        expect(m.enviar).not.toHaveBeenCalled()
      })

      it('sin correo personal válido: error ANTES de generar nada', async () => {
        cargar('employees', [persona({ correo_personal: null })])
        const r = await crearSolicitudFirma(ANA, '', TAREA)
        expect(r.ok).toBe(false)
        expect((r as { error: string }).error).toContain('correo personal')
        expect(m.generar).not.toHaveBeenCalled()
        expect(doble.escriturasHechas()).toEqual([])
      })

      it('una tarea de texto ya firmada no genera', async () => {
        cargar('rrhh_solicitudes_firma', [solicitudFila({ estado: 'firmada', proceso_tarea_id: TAREA })])
        expect(await crearSolicitudFirma(ANA, '', TAREA)).toEqual({ ok: false, error: 'Esa tarea ya está firmada' })
        expect(m.generar).not.toHaveBeenCalled()
      })

      it('una tarea de texto sin código no sirve', async () => {
        cargar('rrhh_proceso_tareas', [tareaTexto({ plantilla_firma_codigo: null })])
        expect(await crearSolicitudFirma(ANA, '', TAREA)).toEqual({
          ok: false, error: 'Esa tarea no existe, no es de este colaborador o no pide una firma',
        })
        expect(m.generar).not.toHaveBeenCalled()
      })

      it('si emitir falla SIN dejar solicitud: se borra el PDF generado', async () => {
        m.fallaInsertSolicitud = {}
        const r = await crearSolicitudFirma(ANA, '', TAREA)
        expect(r.ok).toBe(false)
        expect(almacen.borrados).toEqual([RUTA_GEN])
      })

      it('si ya hay una pendiente vigente de la tarea: error y se borra el PDF generado', async () => {
        cargar('rrhh_solicitudes_firma', [{ id: 'vigente', estado: 'pendiente', caduca_el: futuro() }])
        const r = await crearSolicitudFirma(ANA, '', TAREA)
        expect((r as { error: string }).error).toMatch(/pendiente/i)
        expect(doble.de('rrhh_solicitudes_firma', 'insert')).toEqual([])
        expect(almacen.borrados).toEqual([RUTA_GEN])
      })

      it('si la solicitud se creó y solo falló el correo: el PDF se queda', async () => {
        m.enviar.mockResolvedValue({ error: 'sin servicio' })
        const r = await crearSolicitudFirma(ANA, '', TAREA)
        expect(r).toMatchObject({ ok: false, solicitudId: 'nuevo' })
        expect(almacen.borrados).toEqual([])
      })
    })
  })
})

// ───────────────────────────── reenviar ─────────────────────────────
describe('reenviarSolicitudFirma', () => {
  beforeEach(() => {
    cargar('rrhh_solicitudes_firma', [solicitudFila()])
  })

  it('sin canEdit: error y nada escrito', async () => {
    m.rol = 'auditor'
    expect((await reenviarSolicitudFirma(SOLICITUD)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('en consolidado: el motivo', async () => {
    m.consolidado = true
    expect(await reenviarSolicitudFirma(SOLICITUD)).toEqual({ ok: false, error: CONSOLIDADO })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una solicitud que no existe o es de otra empresa: error', async () => {
    cargar('rrhh_solicitudes_firma', [])
    expect((await reenviarSolicitudFirma(SOLICITUD)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una persona fuera del ámbito: error', async () => {
    cargar('employees', [])
    expect(await reenviarSolicitudFirma(SOLICITUD)).toEqual({ ok: false, error: FUERA })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each(['firmada', 'anulada'])('una solicitud %s no se reenvía', async (estado) => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ estado })])
    expect((await reenviarSolicitudFirma(SOLICITUD)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('sin FIRMA_URL_BASE falla nombrándola y no anula la solicitud anterior', async () => {
    delete process.env.FIRMA_URL_BASE
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect((r as { error: string }).error).toContain('FIRMA_URL_BASE')
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('sin correo personal no anula nada', async () => {
    cargar('employees', [persona({ correo_personal: '' })])
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect((r as { error: string }).error).toContain('correo personal')
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('anula la vigente, inserta una nueva con otro token_hash y el viejo deja de servir', async () => {
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect(r.ok).toBe(true)

    const [baja] = doble.de('rrhh_solicitudes_firma', 'update')
    expect(baja!.payload).toEqual({ estado: 'anulada' })
    expect(baja!.filtros).toContain(`eq:id=${SOLICITUD}`)
    expect(baja!.filtros).toContain('eq:estado=pendiente')

    const [alta] = doble.de('rrhh_solicitudes_firma', 'insert')
    const p = alta!.payload as Record<string, unknown>
    expect(p.token_hash).toMatch(HEX64)
    expect(p.token_hash).not.toBe('b'.repeat(64))
    expect(p).toEqual(expect.objectContaining({
      employee_id: ANA, empresa_id: MPL, estado: 'pendiente', creada_por_email: 'rrhh@mpl.hn',
      plantilla_nombre: 'Reglamento interno', plantilla_storage_path: 'plantillas/emp-mpl/abc.pdf',
      plantilla_sha256: 'a'.repeat(64), plantilla_version: 2,
    }))
    // La anulación va ANTES: si no, el índice único de pendientes bloquearía el insert.
    expect(posicion('rrhh_solicitudes_firma', 'update')).toBeLessThan(posicion('rrhh_solicitudes_firma', 'insert'))

    const { correo, enlace, token } = correoEnviado()
    expect(correo.to).toBe('ana.perez@gmail.com')
    expect(enlace.startsWith(`${BASE}/firmar/`)).toBe(true)
    expect(hashToken(token)).toBe(p.token_hash)
    expect(JSON.stringify(doble.anotaciones)).not.toContain(token)
    expect(JSON.stringify(r)).not.toContain(token)
  })

  describe('hoja de responsabilidad de equipos (solicitud con filas en rrhh_solicitud_equipos)', () => {
    beforeEach(() => {
      cargar('rrhh_solicitud_equipos', [{ asset_id: 'asset-1', datos: { tipo: 'laptop' } }])
    })

    it('manda al correo corporativo aun con correo_personal nulo, y lo pide Tecnología (IT)', async () => {
      cargar('employees', [persona({ correo_personal: null })])
      const r = await reenviarSolicitudFirma(SOLICITUD)
      expect(r.ok).toBe(true)
      const { correo } = correoEnviado()
      expect(correo.to).toBe('ana@mpl.hn')
      expect(correo.text).toContain('Tecnología (IT)')
    })

    it('ignora el correo personal aunque exista', async () => {
      await reenviarSolicitudFirma(SOLICITUD)
      expect(correoEnviado().correo.to).toBe('ana@mpl.hn')
    })

    it('los vínculos conservan datos y van a la empresa de la persona', async () => {
      await reenviarSolicitudFirma(SOLICITUD)
      const [v] = doble.de('rrhh_solicitud_equipos', 'upsert')
      expect(v!.payload).toEqual([expect.objectContaining({
        asset_id: 'asset-1', datos: { tipo: 'laptop' }, empresa_id: MPL,
      })])
    })

    it('si vincular falla una vez y luego pasa: ok', async () => {
      m.fallasVinculo = 1
      expect((await reenviarSolicitudFirma(SOLICITUD)).ok).toBe(true)
      expect(doble.de('rrhh_solicitud_equipos', 'upsert')).toHaveLength(2)
      expect(doble.de('rrhh_solicitudes_firma', 'update').filter(u => (u.payload as { estado: string }).estado === 'anulada'))
        .toHaveLength(1) // solo la vieja
    })

    it('si vincular falla dos veces: anula la nueva (acotado a pendiente) y devuelve el error', async () => {
      m.fallasVinculo = 2
      const r = await reenviarSolicitudFirma(SOLICITUD)
      expect(r).toEqual({ ok: false, error: 'No se pudo vincular los equipos a la nueva hoja; vuelve a pedirla.' })
      const bajas = doble.de('rrhh_solicitudes_firma', 'update')
      expect(bajas).toHaveLength(2) // la vieja y la nueva
      expect(bajas[1]!.payload).toEqual({ estado: 'anulada' })
      expect(bajas[1]!.filtros).toContain('eq:estado=pendiente')
    })

    it('si el correo falla pero la fila se creó: vincula los equipos igual', async () => {
      m.enviar.mockResolvedValue({ error: 'sin servicio' })
      const r = await reenviarSolicitudFirma(SOLICITUD)
      expect(r.ok).toBe(false)
      expect(doble.de('rrhh_solicitud_equipos', 'upsert')).toHaveLength(1)
    })

    it('si el correo falla y vincular también: anula la nueva', async () => {
      m.enviar.mockResolvedValue({ error: 'sin servicio' })
      m.fallasVinculo = 2
      const r = await reenviarSolicitudFirma(SOLICITUD)
      expect((r as { error: string }).error).toContain('vuelve a pedirla')
      expect(doble.de('rrhh_solicitudes_firma', 'update')).toHaveLength(2)
    })

    it('vincula los equipos a la solicitud nueva', async () => {
      await reenviarSolicitudFirma(SOLICITUD)
      const [v] = doble.de('rrhh_solicitud_equipos', 'upsert')
      const filas = v!.payload as { asset_id: string }[]
      expect(filas.map(f => f.asset_id)).toEqual(['asset-1'])
    })
  })

  describe('reenvío según el tipo de documento de equipos', () => {
    const SIN_PERSONAL = 'La persona no tiene correo personal válido: no se puede reenviar la constancia'

    describe('constancia de devolución', () => {
      beforeEach(() => {
        cargar('rrhh_solicitud_equipos', [{ asset_id: 'asset-1', tipo: 'devolucion', datos: { tipo: 'laptop' } }])
      })

      it('manda al correo personal (nunca al corporativo), lo pide Tecnología (IT) y vincula como devolucion', async () => {
        const r = await reenviarSolicitudFirma(SOLICITUD)
        expect(r.ok).toBe(true)
        const { correo } = correoEnviado()
        expect(correo.to).toBe('ana.perez@gmail.com')
        expect(correo.to).not.toBe('ana@mpl.hn')
        expect(correo.text).toContain('Tecnología (IT)')
        const [v] = doble.de('rrhh_solicitud_equipos', 'upsert')
        expect(v!.payload).toEqual([expect.objectContaining({
          asset_id: 'asset-1', tipo: 'devolucion', datos: { tipo: 'laptop' }, empresa_id: MPL,
        })])
      })

      it('lee el tipo junto con los datos de los vínculos', async () => {
        await reenviarSolicitudFirma(SOLICITUD)
        const lectura = doble.peticiones.find(p => p.includes('rrhh_solicitud_equipos'))
        expect(lectura).toContain('tipo')
      })

      it('un conjunto mixto [hoja, devolucion] va por el camino del correo personal', async () => {
        cargar('rrhh_solicitud_equipos', [
          { asset_id: 'asset-1', tipo: 'hoja', datos: { tipo: 'laptop' } },
          { asset_id: 'asset-2', tipo: 'devolucion', datos: { tipo: 'monitor' } },
        ])
        const r = await reenviarSolicitudFirma(SOLICITUD)
        expect(r.ok).toBe(true)
        expect(correoEnviado().correo.to).toBe('ana.perez@gmail.com')
      })

      it('sin correo personal válido: error y la solicitud anterior sigue pendiente', async () => {
        cargar('employees', [persona({ correo_personal: null })])
        const r = await reenviarSolicitudFirma(SOLICITUD)
        expect(r).toEqual({ ok: false, error: SIN_PERSONAL })
        expect(doble.de('rrhh_solicitudes_firma', 'update')).toEqual([])
        expect(doble.de('rrhh_solicitudes_firma', 'insert')).toEqual([])
        expect(m.enviar).not.toHaveBeenCalled()
      })

      it('con el correo personal igual al corporativo tampoco se reenvía', async () => {
        cargar('employees', [persona({ correo_personal: 'ana@mpl.hn' })])
        const r = await reenviarSolicitudFirma(SOLICITUD)
        expect(r).toEqual({ ok: false, error: SIN_PERSONAL })
        expect(doble.de('rrhh_solicitudes_firma', 'update')).toEqual([])
      })

      it('si vincular falla dos veces: dice «constancia» y anula la nueva', async () => {
        m.fallasVinculo = 2
        const r = await reenviarSolicitudFirma(SOLICITUD)
        expect(r).toEqual({
          ok: false, error: 'No se pudo vincular los equipos a la nueva constancia; vuelve a pedirla.',
        })
        expect(doble.de('rrhh_solicitudes_firma', 'update')).toHaveLength(2)
      })
    })

    it('una hoja explícita sigue al corporativo y vincula con tipo hoja', async () => {
      cargar('rrhh_solicitud_equipos', [{ asset_id: 'asset-1', tipo: 'hoja', datos: { tipo: 'laptop' } }])
      const r = await reenviarSolicitudFirma(SOLICITUD)
      expect(r.ok).toBe(true)
      const { correo } = correoEnviado()
      expect(correo.to).toBe('ana@mpl.hn')
      expect(correo.text).toContain('Tecnología (IT)')
      const [v] = doble.de('rrhh_solicitud_equipos', 'upsert')
      expect(v!.payload).toEqual([expect.objectContaining({ asset_id: 'asset-1', tipo: 'hoja' })])
    })

    it('una hoja sin tipo en la lectura se trata como hoja', async () => {
      cargar('rrhh_solicitud_equipos', [{ asset_id: 'asset-1', datos: {} }])
      await reenviarSolicitudFirma(SOLICITUD)
      expect(correoEnviado().correo.to).toBe('ana@mpl.hn')
      const [v] = doble.de('rrhh_solicitud_equipos', 'upsert')
      expect(v!.payload).toEqual([expect.objectContaining({ tipo: 'hoja' })])
    })
  })

  it('una solicitud SIN filas de equipos sigue usando correo_personal', async () => {
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect(r.ok).toBe(true)
    expect(correoEnviado().correo.to).toBe('ana.perez@gmail.com')
    expect(doble.de('rrhh_solicitud_equipos', 'upsert')).toEqual([])
  })

  it('una pendiente ya vencida por fecha se marca vencida (no anulada)', async () => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ caduca_el: pasado() })])
    expect((await reenviarSolicitudFirma(SOLICITUD)).ok).toBe(true)
    const [baja] = doble.de('rrhh_solicitudes_firma', 'update')
    expect(baja!.payload).toEqual({ estado: 'vencida' })
  })

  it('una ya marcada vencida se reemite sin tocarla otra vez', async () => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ estado: 'vencida' })])
    expect((await reenviarSolicitudFirma(SOLICITUD)).ok).toBe(true)
    expect(doble.de('rrhh_solicitudes_firma', 'update')).toEqual([])
    expect(doble.de('rrhh_solicitudes_firma', 'insert')).toHaveLength(1)
  })

  it('reenviar una solicitud cuya tarea ya tiene una firmada: error y nada escrito', async () => {
    cargar('rrhh_solicitudes_firma', [
      solicitudFila({ estado: 'vencida', proceso_tarea_id: TAREA }),
      solicitudFila({ id: 'otra', estado: 'firmada', proceso_tarea_id: TAREA }),
    ])
    expect(await reenviarSolicitudFirma(SOLICITUD)).toEqual({ ok: false, error: 'Esa tarea ya está firmada' })
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('conserva la tarea de proceso de la solicitud original', async () => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ proceso_tarea_id: TAREA })])
    await reenviarSolicitudFirma(SOLICITUD)
    const [alta] = doble.de('rrhh_solicitudes_firma', 'insert')
    expect((alta!.payload as { proceso_tarea_id: string }).proceso_tarea_id).toBe(TAREA)
  })

  it('si el correo falla, la nueva queda y el error dice que se puede reenviar de nuevo', async () => {
    m.enviar.mockResolvedValue({ error: 'No se pudo contactar al servicio de correo' })
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/reenv/i)
    expect(doble.de('rrhh_solicitudes_firma', 'insert')).toHaveLength(1)
    expect(doble.de('rrhh_solicitudes_firma', 'delete')).toEqual([])
  })

  it('si el insert falla DESPUÉS de anular la vigente, el mensaje dice que no queda enlace válido', async () => {
    m.fallaInsertSolicitud = {}
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/sin ningún enlace válido/)
    expect((r as { error: string }).error).toMatch(/solicitud nueva/i)
    // La vigente sí se anuló, y la bandeja tiene que enterarse aunque el insert haya fallado.
    expect(doble.de('rrhh_solicitudes_firma', 'update')).toHaveLength(1)
    expect(m.revalidar).toHaveBeenCalled()
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it('un 23505 tras anular la vigente NO dice «ya hay una pendiente» (sería falso: ya se cerró)', async () => {
    m.fallaInsertSolicitud = { code: '23505' }
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect((r as { error: string }).error).not.toMatch(/ya hay una solicitud pendiente/i)
    expect((r as { error: string }).error).toMatch(/sin ningún enlace válido/)
  })

  it('un 23505 al insertar da el error amable', async () => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ estado: 'vencida' })])
    doble.escrituras.set('rrhh_solicitudes_firma', {
      data: null, error: { message: 'duplicate key', code: '23505' } as never,
    })
    const r = await reenviarSolicitudFirma(SOLICITUD)
    expect((r as { error: string }).error).toMatch(/ya hay una solicitud pendiente/i)
    expect(m.enviar).not.toHaveBeenCalled()
  })
})

// ───────────────────────────── anular ─────────────────────────────
describe('anularSolicitudFirma', () => {
  beforeEach(() => {
    cargar('rrhh_solicitudes_firma', [solicitudFila()])
  })

  it('sin canEdit: error y nada escrito', async () => {
    m.rol = 'auditor'
    expect((await anularSolicitudFirma(SOLICITUD)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('en consolidado: el motivo', async () => {
    m.consolidado = true
    expect(await anularSolicitudFirma(SOLICITUD)).toEqual({ ok: false, error: CONSOLIDADO })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una pendiente pasa a anulada, acotada a que siga pendiente', async () => {
    expect(await anularSolicitudFirma(SOLICITUD)).toEqual({ ok: true })
    const [baja] = doble.de('rrhh_solicitudes_firma', 'update')
    expect(baja!.payload).toEqual({ estado: 'anulada' })
    expect(baja!.filtros).toContain(`eq:id=${SOLICITUD}`)
    expect(baja!.filtros).toContain('eq:estado=pendiente')
    expect(baja!.filtros).toContain(`eq:empresa_id=${MPL}`)
  })

  it.each(['firmada', 'vencida', 'anulada'])('una %s no se anula', async (estado) => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ estado })])
    expect((await anularSolicitudFirma(SOLICITUD)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una solicitud que no existe en el ámbito: error', async () => {
    cargar('rrhh_solicitudes_firma', [])
    expect((await anularSolicitudFirma(SOLICITUD)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('una persona fuera del ámbito: error', async () => {
    cargar('employees', [])
    expect(await anularSolicitudFirma(SOLICITUD)).toEqual({ ok: false, error: FUERA })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

// ───────────────────────────── descargar el firmado ─────────────────────────────
describe('urlDescargaFirmado', () => {
  const RUTA_FIRMADO = `firmados/${MPL}/${SOLICITUD}.pdf`
  beforeEach(() => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ estado: 'firmada' })])
    cargar('rrhh_firmas', [{ pdf_firmado_path: RUTA_FIRMADO }])
  })

  it('sin canEdit: error y ninguna URL firmada', async () => {
    m.rol = 'auditor'
    expect((await urlDescargaFirmado(SOLICITUD)).ok).toBe(false)
    expect(almacen.firmadas).toEqual([])
  })

  it('firma una URL corta del PDF firmado en rrhh-firmas, leído por el ámbito', async () => {
    const r = await urlDescargaFirmado(SOLICITUD)
    expect(r).toEqual({ ok: true, url: `https://firmada.test/${RUTA_FIRMADO}` })
    expect(almacen.firmadas).toEqual([expect.objectContaining({ path: RUTA_FIRMADO, segundos: 300 })])
    const [lectura] = doble.de('rrhh_firmas', 'select')
    expect(lectura!.filtros).toContain(`eq:solicitud_id=${SOLICITUD}`)
    expect(lectura!.filtros).toContain(`eq:empresa_id=${MPL}`)
  })

  it('funciona en consolidado: no escribe nada', async () => {
    m.consolidado = true
    expect((await urlDescargaFirmado(SOLICITUD)).ok).toBe(true)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it.each(['pendiente', 'vencida', 'anulada'])('una %s no tiene firmado que descargar', async (estado) => {
    cargar('rrhh_solicitudes_firma', [solicitudFila({ estado })])
    expect((await urlDescargaFirmado(SOLICITUD)).ok).toBe(false)
    expect(almacen.firmadas).toEqual([])
  })

  it('una solicitud fuera del ámbito, o una persona fuera del alcance: error', async () => {
    cargar('rrhh_solicitudes_firma', [])
    expect((await urlDescargaFirmado(SOLICITUD)).ok).toBe(false)
    cargar('rrhh_solicitudes_firma', [solicitudFila({ estado: 'firmada' })])
    cargar('employees', [])
    expect(await urlDescargaFirmado(SOLICITUD)).toEqual({ ok: false, error: FUERA })
    expect(almacen.firmadas).toEqual([])
  })

  it('sin fila de firma, o si Storage no firma: error', async () => {
    cargar('rrhh_firmas', [])
    expect((await urlDescargaFirmado(SOLICITUD)).ok).toBe(false)
    cargar('rrhh_firmas', [{ pdf_firmado_path: RUTA_FIRMADO }])
    almacen.errorFirmada = { message: 'boom' }
    expect((await urlDescargaFirmado(SOLICITUD)).ok).toBe(false)
  })
})

// ───────────────────────────── bandeja ─────────────────────────────
describe('getBandejaFirmas', () => {
  const fila = (extra: Record<string, unknown>) => ({
    id: 's', employee_id: ANA, plantilla_nombre: 'Reglamento', plantilla_version: 1, estado: 'pendiente',
    caduca_el: futuro(), created_at: '2026-12-01T10:00:00Z', creada_por_email: 'rrhh@mpl.hn',
    proceso_tarea_id: null, empleado: { first_name: 'Ana', last_name: 'Pérez' }, ...extra,
  })

  it('calcula el estado efectivo: una pendiente pasada de fecha se ve vencida', async () => {
    cargar('rrhh_solicitudes_firma', [
      fila({ id: 'a', caduca_el: pasado() }),
      fila({ id: 'b' }),
      fila({ id: 'c', estado: 'firmada', caduca_el: pasado() }),
    ])
    const r = await getBandejaFirmas(ambitoUna(MPL), alcanceTodos())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.filas.map(f => [f.id, f.estado])).toEqual([['a', 'vencida'], ['b', 'pendiente'], ['c', 'firmada']])
    expect(r.filas[0]).toEqual(expect.objectContaining({
      empleado: 'Ana Pérez', documento: 'Reglamento', version: 1, creadaPor: 'rrhh@mpl.hn',
    }))
  })

  it('es de solo lectura y va acotada por empresa', async () => {
    cargar('rrhh_solicitudes_firma', [fila({})])
    await getBandejaFirmas(ambitoUna(MPL), alcanceTodos())
    expect(doble.escriturasHechas()).toEqual([])
    const [lectura] = doble.de('rrhh_solicitudes_firma', 'select')
    expect(lectura!.filtros).toContain(`eq:empresa_id=${MPL}`)
  })

  it('con alcance de equipo solo salen las personas que alcanza', async () => {
    cargar('rrhh_solicitudes_firma', [fila({ id: 'mia', employee_id: ANA }), fila({ id: 'ajena', employee_id: 'otro-id-2' })])
    const r = await getBandejaFirmas(ambitoUna(MPL), alcanceEquipo([ANA]))
    expect(r.ok && r.filas.map(f => f.id)).toEqual(['mia'])
  })

  it('un error de lectura se devuelve, no se traga', async () => {
    cargar('rrhh_solicitudes_firma', [], { message: 'caído' })
    expect((await getBandejaFirmas(ambitoUna(MPL), alcanceTodos())).ok).toBe(false)
  })
})

// ───────────────────────────── estructura ─────────────────────────────
describe('estructura de lib/firma/actions.ts', () => {
  const fuente = readFileSync('lib/firma/actions.ts', 'utf8')

  it('es un archivo de server actions', () => {
    expect(fuente.trimStart().startsWith("'use server'")).toBe(true)
  })

  it('NO exporta la bandeja: recibiría un ámbito que mandaría el cliente (la fuga H2)', () => {
    expect(fuente).not.toMatch(/export (async )?function getBandejaFirmas/)
  })

  it('el token en claro no se escribe en consola', () => {
    const codigo = fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')
    for (const linea of codigo.split('\n').filter(l => /console\./.test(l))) {
      expect(linea, 'un console.* menciona el token o el enlace').not.toMatch(/token|enlace/i)
    }
  })
})
