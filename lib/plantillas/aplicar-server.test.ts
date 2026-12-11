import { createHash } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Aplicar una plantilla a personas, sobre una base y un Storage EN MEMORIA con estado (como
 * `hoja-equipos-server.test.ts`): los filtros sí se aplican. Corre el código real de
 * `clienteConAmbito`, `emitir`, `armarBloques` y `renderizarHoja`; solo se dobla Supabase, el correo
 * y `revalidatePath`.
 */

type Fila = Record<string, unknown>
const bd = vi.hoisted(() => ({
  filas: {} as Record<string, Record<string, unknown>[]>,
  objetos: new Map<string, Uint8Array>(),
  subidas: [] as string[],
  borrados: [] as string[],
  enviar: undefined as unknown as ReturnType<typeof import('vitest').vi.fn<(c: unknown) => Promise<unknown>>>,
  falla: { subida: false, solicitud: false },
}))

vi.mock('@/lib/supabase/server', async () => {
  const { randomUUID } = await import('node:crypto')
  type Filtro = (f: Fila) => boolean
  class Builder {
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    private payload: Fila | Fila[] = {}
    private filtros: Filtro[] = []
    private tope: number | null = null
    constructor(private readonly tabla: string) {}
    select() { return this }
    insert(p: Fila | Fila[]) { this.op = 'insert'; this.payload = p; return this }
    update(p: Fila) { this.op = 'update'; this.payload = p; return this }
    delete() { this.op = 'delete'; return this }
    eq(c: string, v: unknown) { this.filtros.push(f => f[c] === v); return this }
    neq(c: string, v: unknown) { this.filtros.push(f => f[c] !== v); return this }
    in(c: string, vs: unknown[]) { this.filtros.push(f => vs.includes(f[c])); return this }
    is(c: string, v: null) { this.filtros.push(f => (f[c] ?? null) === v); return this }
    order() { return this }
    limit(n: number) { this.tope = n; return this }
    private coincide(f: Fila) { return this.filtros.every(fn => fn(f)) }
    private run(): { data: Fila[] | null; error: { message: string; code?: string } | null } {
      const filas = (bd.filas[this.tabla] ??= [])
      if (this.op === 'select') {
        const r = filas.filter(f => this.coincide(f)).map(f => ({ ...f }))
        return { data: this.tope === null ? r : r.slice(0, this.tope), error: null }
      }
      if (this.op === 'insert') {
        if (this.tabla === 'rrhh_solicitudes_firma' && bd.falla.solicitud) return { data: null, error: { message: 'boom' } }
        const nuevas = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p): Fila => ({ id: randomUUID(), ...p }))
        filas.push(...nuevas)
        return { data: nuevas.map(n => ({ id: n.id })), error: null }
      }
      const tocadas = filas.filter(f => this.coincide(f))
      if (this.op === 'update') for (const f of tocadas) Object.assign(f, this.payload)
      else bd.filas[this.tabla] = filas.filter(f => !tocadas.includes(f))
      return { data: tocadas.map(f => ({ id: f.id })), error: null }
    }
    maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }) }
    then(ok?: (r: unknown) => unknown, ko?: (e: unknown) => unknown) { return Promise.resolve(this.run()).then(ok, ko) }
  }
  const supabase = {
    from: (t: string) => new Builder(t),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array, op?: { upsert?: boolean; contentType?: string }) => {
          if (bd.falla.subida) return { data: null, error: { message: 'boom' } }
          if (op?.contentType !== 'application/pdf') return { data: null, error: { message: 'tipo' } }
          bd.objetos.set(`${bucket}/${path}`, bytes)
          bd.subidas.push(`${bucket}/${path}`)
          return { data: { path }, error: null }
        },
        remove: async (paths: string[]) => {
          for (const p of paths) { bd.objetos.delete(`${bucket}/${p}`); bd.borrados.push(`${bucket}/${p}`) }
          return { data: [], error: null }
        },
      }),
    },
  }
  return { getSupabase: () => supabase }
})
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/correo', async () => {
  const { vi: v } = await import('vitest')
  bd.enviar = v.fn(async () => ({ success: true }))
  return { enviarCorreo: (c: unknown) => bd.enviar(c) }
})

const { aplicarAPersonas, getPersonasAplicables, generarPdfDeTexto, MAX_PERSONAS_POR_PEDIDO } = await import('./aplicar-server')
const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
const { alcanceTodos, alcanceEquipo } = await import('@/lib/rrhh/alcance')

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const ANA = '11111111-1111-4111-8111-111111111111'
const BRUNO = '22222222-2222-4222-8222-222222222222'
const SINCORREO = '33333333-3333-4333-8333-333333333333'
const OTRA = '44444444-4444-4444-8444-444444444444'
const CODIGO = 'libre_acuerdo'
const SHA_PDF = 'a'.repeat(64)

const ctxDe = (extra: Record<string, unknown> = {}) => ({
  email: 'carlos@mpl.hn', ambito: ambitoUna(MPL), alcance: alcanceTodos(), perms: {}, empresas: [],
  puedeVerConsolidado: false, ...extra,
}) as unknown as import('@/lib/rrhh/guard').ContextoRrhh

const tabla = (t: string) => (bd.filas[t] ??= [])
const solicitudes = () => tabla('rrhh_solicitudes_firma')
const futuro = () => new Date(Date.now() + 3 * 86400_000).toISOString()
const pasado = () => new Date(Date.now() - 3 * 86400_000).toISOString()
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

beforeEach(() => {
  for (const k of Object.keys(bd.filas)) delete bd.filas[k]
  bd.objetos.clear()
  bd.subidas.length = 0
  bd.borrados.length = 0
  bd.falla = { subida: false, solicitud: false }
  bd.enviar.mockReset()
  bd.enviar.mockResolvedValue({ success: true })
  process.env.FIRMA_URL_BASE = 'https://portal.mpl.hn'
  tabla('employees').push(
    { id: ANA, empresa_id: MPL, status: 'active', first_name: 'Ana', last_name: 'Pérez', email: 'ana@mpl.hn', correo_personal: 'ana.perez@gmail.com' },
    { id: BRUNO, empresa_id: MPL, status: 'active', first_name: 'Bruno', last_name: 'Gómez', email: 'bruno@mpl.hn', correo_personal: 'bruno@gmail.com' },
    { id: SINCORREO, empresa_id: MPL, status: 'active', first_name: 'Sara', last_name: 'Sin', email: 'sara@mpl.hn', correo_personal: null },
    { id: OTRA, empresa_id: AISA, status: 'active', first_name: 'Olga', last_name: 'Aisa', email: 'olga@aisa.hn', correo_personal: 'olga@gmail.com' },
    { id: 'it-1', empresa_id: MPL, status: 'active', first_name: 'Carlos', last_name: 'Rivera', email: 'carlos@mpl.hn', correo_personal: null },
  )
  tabla('rrhh_empresas').push({ id: MPL, nombre: 'MPL Asesores' }, { id: AISA, nombre: 'AISA' })
  tabla('rrhh_plantillas_documento').push(
    { id: 't0', empresa_id: MPL, codigo: CODIGO, version: 1, titulo: 'Acuerdo viejo', texto: 'viejo', activa: false },
    {
      id: 't1', empresa_id: MPL, codigo: CODIGO, version: 2, titulo: 'Acuerdo de confidencialidad',
      texto: 'Yo, **{{persona_nombre}}**, de {{empresa_nombre}}, acepto el {{fecha}}.', activa: true,
    },
    { id: 't2', empresa_id: AISA, codigo: CODIGO, version: 1, titulo: 'Acuerdo AISA', texto: 'Hola {{persona_nombre}}', activa: true },
    { id: 't3', empresa_id: MPL, codigo: 'hoja_responsabilidad_equipos', version: 1, titulo: 'Hoja', texto: '{{equipos}}', activa: true },
  )
  tabla('rrhh_plantillas_firma').push(
    { id: 'pdf-1', empresa_id: MPL, nombre: 'Reglamento', storage_path: 'plantillas/emp-mpl/r.pdf', sha256: SHA_PDF, version: 3, activa: true },
    { id: 'pdf-2', empresa_id: MPL, nombre: 'Reglamento', storage_path: 'plantillas/emp-mpl/r0.pdf', sha256: SHA_PDF, version: 2, activa: false },
    { id: 'pdf-3', empresa_id: AISA, nombre: 'Otro', storage_path: 'plantillas/emp-aisa/o.pdf', sha256: SHA_PDF, version: 1, activa: true },
  )
})
afterEach(() => {
  delete process.env.FIRMA_URL_BASE
})

const TEXTO = { tipo: 'texto', codigo: CODIGO } as const
const PDF = { tipo: 'pdf', plantillaId: 'pdf-1' } as const

describe('aplicarAPersonas: caminos felices', () => {
  it('texto libre: sube un PDF a plantillas-aplicadas/<empresa>/ y emite con la copia', async () => {
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toEqual({ ok: true, resultados: [{ employeeId: ANA, nombre: 'Ana Pérez', estado: 'solicitado' }] })

    expect(bd.subidas).toHaveLength(1)
    const clave = bd.subidas[0]!
    expect(clave).toMatch(/^rrhh-firmas\/plantillas-aplicadas\/emp-mpl\/[0-9a-f-]{36}\.pdf$/)
    const bytes = bd.objetos.get(clave)!
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0)

    expect(solicitudes()).toHaveLength(1)
    expect(solicitudes()[0]).toMatchObject({
      employee_id: ANA, empresa_id: MPL, estado: 'pendiente', proceso_tarea_id: null,
      plantilla_nombre: 'Acuerdo de confidencialidad',
      plantilla_storage_path: clave.replace('rrhh-firmas/', ''),
      plantilla_sha256: sha(bytes),
      plantilla_version: 2,
      creada_por_email: 'carlos@mpl.hn',
    })
    expect(bd.enviar).toHaveBeenCalledTimes(1)
  })

  it('PDF subido: emite con nombre, ruta, hash y versión de la plantilla activa y sin subir nada', async () => {
    const r = await aplicarAPersonas(ctxDe(), PDF, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ employeeId: ANA, estado: 'solicitado' }] })
    expect(bd.subidas).toHaveLength(0)
    expect(solicitudes()[0]).toMatchObject({
      employee_id: ANA, plantilla_nombre: 'Reglamento', plantilla_storage_path: 'plantillas/emp-mpl/r.pdf',
      plantilla_sha256: SHA_PDF, plantilla_version: 3, proceso_tarea_id: null,
    })
  })

  it('varias personas: cada una con su estado y su PDF', async () => {
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA, BRUNO])
    expect(r.ok && r.resultados.map(x => x.estado)).toEqual(['solicitado', 'solicitado'])
    expect(bd.subidas).toHaveLength(2)
    expect(solicitudes()).toHaveLength(2)
  })
})

describe('aplicarAPersonas: validación del pedido', () => {
  it('la plantilla de sistema se rechaza', async () => {
    const r = await aplicarAPersonas(ctxDe(), { tipo: 'texto', codigo: 'hoja_responsabilidad_equipos' }, [ANA])
    expect(r.ok).toBe(false)
    expect(bd.subidas).toHaveLength(0)
    expect(solicitudes()).toHaveLength(0)
  })

  it('ids repetidos cuentan una vez', async () => {
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA, ANA, ANA])
    expect(r.ok && r.resultados).toHaveLength(1)
    expect(solicitudes()).toHaveLength(1)
  })

  it('más de 50 personas se rechaza sin tocar nada', async () => {
    const ids = Array.from({ length: MAX_PERSONAS_POR_PEDIDO + 1 }, (_, i) => `id-${i}`)
    const r = await aplicarAPersonas(ctxDe(), TEXTO, ids)
    expect(r.ok).toBe(false)
    expect(bd.subidas).toHaveLength(0)
    expect(solicitudes()).toHaveLength(0)
    expect(bd.enviar).not.toHaveBeenCalled()
  })

  it('ids que no son texto se rechazan', async () => {
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [1, null, {}] as unknown as string[])
    expect(r.ok).toBe(false)
    expect(bd.subidas).toHaveLength(0)
  })

  it('sin personas se rechaza', async () => {
    expect((await aplicarAPersonas(ctxDe(), TEXTO, [])).ok).toBe(false)
  })

  it('un PDF no activo se rechaza', async () => {
    const r = await aplicarAPersonas(ctxDe(), { tipo: 'pdf', plantillaId: 'pdf-2' }, [ANA])
    expect(r.ok).toBe(false)
    expect(solicitudes()).toHaveLength(0)
  })

  it('un PDF de otra empresa se rechaza', async () => {
    const r = await aplicarAPersonas(ctxDe(), { tipo: 'pdf', plantillaId: 'pdf-3' }, [ANA])
    expect(r.ok).toBe(false)
  })

  it('una plantilla de texto que no existe en la empresa se rechaza', async () => {
    const r = await aplicarAPersonas(ctxDe(), { tipo: 'texto', codigo: 'libre_nada' }, [ANA])
    expect(r.ok).toBe(false)
  })

  it('sin empresa activa (consolidado) se rechaza', async () => {
    const r = await aplicarAPersonas(ctxDe({ ambito: ambitoVarias([MPL, AISA]) }), TEXTO, [ANA])
    expect(r.ok).toBe(false)
    expect(bd.subidas).toHaveLength(0)
  })

  it('sin FIRMA_URL_BASE se rechaza antes de subir nada', async () => {
    delete process.env.FIRMA_URL_BASE
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r.ok).toBe(false)
    expect(bd.subidas).toHaveLength(0)
  })
})

describe('aplicarAPersonas: por persona', () => {
  it('una persona de otra empresa sale fuera_de_alcance sin subir nada', async () => {
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [OTRA])
    expect(r).toMatchObject({ ok: true, resultados: [{ employeeId: OTRA, estado: 'fuera_de_alcance' }] })
    expect(bd.subidas).toHaveLength(0)
    expect(solicitudes()).toHaveLength(0)
  })

  it('una persona fuera del alcance (equipo) sale fuera_de_alcance con el mismo mensaje que otra empresa', async () => {
    const r = await aplicarAPersonas(ctxDe({ alcance: alcanceEquipo(['it-1']) }), TEXTO, [ANA, OTRA])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.resultados.map(x => x.estado)).toEqual(['fuera_de_alcance', 'fuera_de_alcance'])
    expect(r.resultados[0]!.mensaje).toBe(r.resultados[1]!.mensaje)
    expect(bd.subidas).toHaveLength(0)
  })

  it('una persona inactiva de la misma empresa sale fuera_de_alcance sin subir nada', async () => {
    tabla('employees').find(e => e.id === ANA)!.status = 'inactive'
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ employeeId: ANA, estado: 'fuera_de_alcance' }] })
    expect(bd.subidas).toHaveLength(0)
    expect(solicitudes()).toHaveLength(0)
  })

  it('una pendiente CON tarea no cuenta como duplicado', async () => {
    solicitudes().push({
      id: 'conTarea', empresa_id: MPL, employee_id: ANA, plantilla_nombre: 'Acuerdo de confidencialidad',
      plantilla_storage_path: 'plantillas/emp-mpl/t.pdf', estado: 'pendiente', caduca_el: futuro(), proceso_tarea_id: 'tarea-1',
    })
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ estado: 'solicitado' }] })
  })

  it('la pendiente de otra persona con el mismo nombre no bloquea', async () => {
    solicitudes().push({
      id: 'deBruno', empresa_id: MPL, employee_id: BRUNO, plantilla_nombre: 'Acuerdo de confidencialidad',
      plantilla_storage_path: 'plantillas/emp-mpl/b.pdf', estado: 'pendiente', caduca_el: futuro(), proceso_tarea_id: null,
    })
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ estado: 'solicitado' }] })
  })

  it('PDF: si liberarPendientes falla no se emite', async () => {
    solicitudes().push({
      id: 'misma', empresa_id: MPL, employee_id: ANA, plantilla_nombre: 'Otro nombre',
      plantilla_storage_path: 'plantillas/emp-mpl/r.pdf', estado: 'pendiente', caduca_el: futuro(), proceso_tarea_id: null,
    })
    const r = await aplicarAPersonas(ctxDe(), PDF, [ANA])
    expect(r.ok && ['error', 'ya_existia']).toContain(r.ok && r.resultados[0]!.estado)
    expect(solicitudes()).toHaveLength(1)
    expect(bd.enviar).not.toHaveBeenCalled()
  })

  it('el aviso de no_enviado no lleva el correo de la persona', async () => {
    bd.enviar.mockResolvedValue({ error: 'rechazado para ana.perez@gmail.com' })
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.resultados[0]!.estado).toBe('no_enviado')
    expect(r.resultados[0]!.mensaje).not.toContain('@')
  })

  it('sin correo personal no sube PDF', async () => {
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [SINCORREO])
    expect(r).toMatchObject({ ok: true, resultados: [{ employeeId: SINCORREO, estado: 'sin_correo' }] })
    expect(bd.subidas).toHaveLength(0)
    expect(solicitudes()).toHaveLength(0)
  })

  it('una pendiente vigente da ya_existia sin segundo PDF', async () => {
    const primera = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(primera.ok && primera.resultados[0]!.estado).toBe('solicitado')
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ employeeId: ANA, estado: 'ya_existia' }] })
    expect(bd.subidas).toHaveLength(1)
    expect(solicitudes()).toHaveLength(1)
  })

  it('una pendiente vigente de un PDF subido da ya_existia', async () => {
    await aplicarAPersonas(ctxDe(), PDF, [ANA])
    const r = await aplicarAPersonas(ctxDe(), PDF, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ estado: 'ya_existia' }] })
    expect(solicitudes()).toHaveLength(1)
  })

  it('una pendiente vencida por fecha se marca vencida y se emite la nueva', async () => {
    solicitudes().push({
      id: 'vieja', empresa_id: MPL, employee_id: ANA, plantilla_nombre: 'Acuerdo de confidencialidad',
      plantilla_storage_path: 'plantillas-aplicadas/emp-mpl/x.pdf', estado: 'pendiente', caduca_el: pasado(), proceso_tarea_id: null,
    })
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ estado: 'solicitado' }] })
    expect(solicitudes().find(s => s.id === 'vieja')!.estado).toBe('vencida')
    expect(solicitudes().filter(s => s.estado === 'pendiente')).toHaveLength(1)
  })

  it('una pendiente de otro documento no bloquea', async () => {
    solicitudes().push({
      id: 'otra', empresa_id: MPL, employee_id: ANA, plantilla_nombre: 'Otro documento',
      plantilla_storage_path: 'plantillas/emp-mpl/z.pdf', estado: 'pendiente', caduca_el: futuro(), proceso_tarea_id: null,
    })
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ estado: 'solicitado' }] })
  })

  it('si el insert falla se borra el PDF subido', async () => {
    bd.falla.solicitud = true
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ employeeId: ANA, estado: 'error' }] })
    expect(bd.subidas).toHaveLength(1)
    expect(bd.borrados).toEqual(bd.subidas)
    expect(bd.objetos.size).toBe(0)
  })

  it('si la subida falla da error y no emite', async () => {
    bd.falla.subida = true
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ estado: 'error' }] })
    expect(solicitudes()).toHaveLength(0)
  })

  it('el correo que falla da no_enviado y la solicitud se queda con su PDF', async () => {
    bd.enviar.mockResolvedValue({ error: 'sin dominio' })
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA])
    expect(r).toMatchObject({ ok: true, resultados: [{ employeeId: ANA, estado: 'no_enviado' }] })
    expect(solicitudes()).toHaveLength(1)
    expect(bd.borrados).toHaveLength(0)
    expect(bd.objetos.size).toBe(1)
  })

  it('un fallo de una persona no detiene a las demás', async () => {
    bd.enviar.mockRejectedValueOnce(new Error('caída'))
    const r = await aplicarAPersonas(ctxDe(), TEXTO, [ANA, BRUNO])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.resultados[0]!.estado).toBe('error')
    expect(r.resultados[1]!.estado).toBe('solicitado')
  })
})

describe('generarPdfDeTexto (tareas de proceso con plantilla de texto)', () => {
  const ANA_P = { first_name: 'Ana', last_name: 'Pérez' }

  it('un código de sistema se rechaza sin subir nada', async () => {
    const r = await generarPdfDeTexto(ctxDe(), MPL, 'hoja_responsabilidad_equipos', ANA_P)
    expect(r.ok).toBe(false)
    expect(bd.subidas).toHaveLength(0)
  })

  it('sin esa plantilla activa en la empresa y sin ninguna copia con ese código: el mensaje con el código, sin subir nada', async () => {
    const r = await generarPdfDeTexto(ctxDe(), MPL, 'libre_nada', ANA_P)
    expect(r).toEqual({ ok: false, error: 'No hay una plantilla de texto «libre_nada» activa en esta empresa' })
    expect(bd.subidas).toHaveLength(0)
  })

  it('sin copia activa pero con otra versión del código: el mensaje muestra el título', async () => {
    tabla('rrhh_plantillas_documento').push(
      { id: 'x1', empresa_id: MPL, codigo: 'libre_vieja', version: 1, titulo: 'Política antigua', texto: 'a', activa: false },
    )
    const r = await generarPdfDeTexto(ctxDe(), MPL, 'libre_vieja', ANA_P)
    expect(r).toEqual({ ok: false, error: 'No hay una plantilla de texto «Política antigua» activa en esta empresa' })
    expect(bd.subidas).toHaveLength(0)
  })

  it('con la plantilla activa: sube un PDF a plantillas-aplicadas/<empresa>/ y devuelve su hash y versión', async () => {
    const r = await generarPdfDeTexto(ctxDe(), MPL, CODIGO, ANA_P)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.nombre).toBe('Acuerdo de confidencialidad')
    expect(r.version).toBe(2)
    expect(r.path).toMatch(/^plantillas-aplicadas\/emp-mpl\/[0-9a-f-]{36}\.pdf$/)
    expect(bd.subidas).toEqual([`rrhh-firmas/${r.path}`])
    const bytes = bd.objetos.get(`rrhh-firmas/${r.path}`)!
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0)
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(r.sha256).toBe(sha(bytes))
    // Nada de solicitudes: eso lo hace quien la llama.
    expect(solicitudes()).toHaveLength(0)
  })

  it('cada empresa usa SU versión activa', async () => {
    const r = await generarPdfDeTexto(ctxDe({ ambito: ambitoUna(AISA) }), AISA, CODIGO, { first_name: 'Olga', last_name: 'Aisa' })
    expect(r.ok && [r.nombre, r.version]).toEqual(['Acuerdo AISA', 1])
    expect(r.ok && r.path).toMatch(/^plantillas-aplicadas\/emp-aisa\//)
  })

  it('una versión nueva del texto entre dos emisiones: la segunda usa la nueva', async () => {
    const primera = await generarPdfDeTexto(ctxDe(), MPL, CODIGO, ANA_P)
    expect(primera.ok && primera.version).toBe(2)
    tabla('rrhh_plantillas_documento').find(f => f.id === 't1')!.activa = false
    tabla('rrhh_plantillas_documento').push({
      id: 't4', empresa_id: MPL, codigo: CODIGO, version: 3, titulo: 'Acuerdo v3', texto: 'Nuevo {{persona_nombre}}', activa: true,
    })
    const segunda = await generarPdfDeTexto(ctxDe(), MPL, CODIGO, ANA_P)
    expect(segunda.ok && [segunda.nombre, segunda.version]).toEqual(['Acuerdo v3', 3])
    expect(primera.ok && segunda.ok && primera.path !== segunda.path).toBe(true)
  })

  it('si la subida falla: error, nunca lanza', async () => {
    bd.falla.subida = true
    const r = await generarPdfDeTexto(ctxDe(), MPL, CODIGO, ANA_P)
    expect(r.ok).toBe(false)
    expect(bd.objetos.size).toBe(0)
  })
})

describe('getPersonasAplicables', () => {
  it('lista solo a las personas del alcance dentro del ámbito, con su correo personal', async () => {
    const r = await getPersonasAplicables({ ambito: ambitoUna(MPL), alcance: alcanceTodos() })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.personas).toEqual([
      { id: ANA, nombre: 'Ana Pérez', tieneCorreoPersonal: true },
      { id: BRUNO, nombre: 'Bruno Gómez', tieneCorreoPersonal: true },
      { id: 'it-1', nombre: 'Carlos Rivera', tieneCorreoPersonal: false },
      { id: SINCORREO, nombre: 'Sara Sin', tieneCorreoPersonal: false },
    ])
  })

  it('respeta el alcance de equipo', async () => {
    const r = await getPersonasAplicables({ ambito: ambitoUna(MPL), alcance: alcanceEquipo([ANA, OTRA]) })
    expect(r.ok && r.personas.map(p => p.id)).toEqual([ANA])
  })
})
