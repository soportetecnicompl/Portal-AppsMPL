import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Orquestación de la hoja de responsabilidad de equipos, de punta a punta sobre una base y un
 * Storage EN MEMORIA con estado (como `firmar.test.ts`): los filtros sí se aplican, así que «otra
 * empresa» o «ya tiene solicitud viva» se prueban con filas reales y no con lecturas vacías.
 * Corre el código real de `clienteConAmbito`, `emitir`, `armarBloques` y `renderizarHoja`; solo se
 * dobla Supabase, el correo y `revalidatePath`.
 */

type Fila = Record<string, unknown>
const bd = vi.hoisted(() => ({
  filas: {} as Record<string, Record<string, unknown>[]>,
  objetos: new Map<string, Uint8Array>(),
  borrados: [] as string[],
  enviar: undefined as unknown as ReturnType<typeof import('vitest').vi.fn<(c: unknown) => Promise<unknown>>>,
  falla: { subida: false, vinculo: false, solicitud: false, lanzaLectura: false },
}))

vi.mock('@/lib/supabase/server', async () => {
  const { randomUUID } = await import('node:crypto')
  type Filtro = (f: Fila) => boolean
  class Builder {
    private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
    private payload: Fila | Fila[] = {}
    private filtros: Filtro[] = []
    private tope: number | null = null
    constructor(private readonly tabla: string) {}
    select() { return this }
    insert(p: Fila | Fila[]) { this.op = 'insert'; this.payload = p; return this }
    upsert(p: Fila[]) { this.op = 'upsert'; this.payload = p; return this }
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
        if (this.tabla === 'rrhh_solicitudes_firma' && bd.falla.lanzaLectura) throw new Error('caída de red')
        const r = filas.filter(f => this.coincide(f)).map(f => ({ ...f }))
        return { data: this.tope === null ? r : r.slice(0, this.tope), error: null }
      }
      if (this.op === 'insert' || this.op === 'upsert') {
        if (this.tabla === 'rrhh_solicitud_equipos' && bd.falla.vinculo) return { data: null, error: { message: 'boom' } }
        if (this.tabla === 'rrhh_solicitudes_firma' && bd.falla.solicitud) return { data: null, error: { message: 'boom' } }
        const nuevas = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p): Fila => ({ id: randomUUID(), ...p }))
        for (const n of nuevas) {
          if (this.tabla === 'rrhh_solicitud_equipos' &&
            filas.some(f => f.solicitud_id === n.solicitud_id && f.asset_id === n.asset_id)) continue
          filas.push(n)
        }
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
          const k = `${bucket}/${path}`
          if (bd.falla.subida) return { data: null, error: { message: 'boom' } }
          if (bd.objetos.has(k) && !op?.upsert) return { data: null, error: { message: 'The resource already exists' } }
          if (op?.contentType !== 'application/pdf') return { data: null, error: { message: 'tipo' } }
          bd.objetos.set(k, bytes)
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

const { solicitarHojaEquipos, anularHojasPendientesDeEquipos } = await import('./hoja-equipos-server')
const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')
const { nombreSolicitud } = await import('./hoja-equipos')

const MPL = 'emp-mpl'
const AISA = 'emp-aisa'
const ANA = '11111111-1111-4111-8111-111111111111'
const LAPTOP = 'a0000000-0000-4000-8000-000000000001'
const CARGADOR = 'a0000000-0000-4000-8000-000000000002'
const MONITOR = 'a0000000-0000-4000-8000-000000000003'
const AJENO = 'a0000000-0000-4000-8000-000000000004'
const CTX = { email: 'carlos@mpl.hn', ambito: ambitoUna(MPL) }

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const tabla = (t: string) => (bd.filas[t] ??= [])
const pdfs = () => [...bd.objetos.keys()].filter(k => k.startsWith('rrhh-firmas/descargos/'))
const solicitudes = () => tabla('rrhh_solicitudes_firma')
const vinculos = () => tabla('rrhh_solicitud_equipos')
const futuro = () => new Date(Date.now() + 3 * 86400_000).toISOString()

/** El texto sembrado por la migración, tal cual. */
const TEXTO = (() => {
  const sql = readFileSync('supabase/migrations/20261205000000_hoja_equipos.sql', 'utf8')
  return /\$texto\$([\s\S]*?)\$texto\$/.exec(sql)![1]!
})()

function equipo(id: string, extra: Fila = {}): Fila {
  return {
    id, empresa_id: MPL, type: 'laptop', brand: 'Lenovo', model: 'V15 G4', serie: 'PF9XB5A31278',
    it_tag: 'IT-001', condicion: 'buena', assigned_to_id: ANA, assigned_date: '2026-11-30',
    parent_id: null, status: 'assigned', ...extra,
  }
}

beforeEach(() => {
  for (const k of Object.keys(bd.filas)) delete bd.filas[k]
  bd.objetos.clear()
  bd.borrados.length = 0
  bd.falla = { subida: false, vinculo: false, solicitud: false, lanzaLectura: false }
  bd.enviar.mockReset()
  bd.enviar.mockResolvedValue({ success: true })
  process.env.FIRMA_URL_BASE = 'https://portal.mpl.hn'
  tabla('employees').push(
    {
      id: ANA, empresa_id: MPL, first_name: 'Ana', last_name: 'Pérez', email: 'ana@mpl.hn',
      correo_personal: 'ana.perez@gmail.com',
    },
    { id: 'it-1', empresa_id: MPL, first_name: 'Carlos', last_name: 'Rivera', email: 'carlos@mpl.hn' },
  )
  tabla('rrhh_empresas').push({ id: MPL, nombre: 'MPL Asesores' }, { id: AISA, nombre: 'AISA' })
  tabla('rrhh_plantillas_documento').push(
    { id: 'p1', empresa_id: MPL, codigo: 'hoja_responsabilidad_equipos', version: 1, titulo: 'Hoja vieja', texto: 'x', activa: false },
    {
      id: 'p2', empresa_id: MPL, codigo: 'hoja_responsabilidad_equipos', version: 2,
      titulo: 'Hoja de Responsabilidad para la Entrega de Equipos de IT', texto: TEXTO, activa: true,
    },
  )
  tabla('assets').push(
    equipo(LAPTOP),
    equipo(CARGADOR, { type: 'accessory', brand: 'Dell', model: 'Cargador 65W', serie: 'CG1', it_tag: 'IT-002', parent_id: LAPTOP }),
    equipo(MONITOR, { type: 'monitor', brand: 'LG', model: '24MK', serie: 'MN1', it_tag: 'IT-003' }),
    equipo(AJENO, { empresa_id: AISA, brand: 'HP', model: 'ProBook', serie: 'HP1', it_tag: 'AI-1' }),
  )
})
afterEach(() => {
  delete process.env.FIRMA_URL_BASE
})

describe('solicitarHojaEquipos', () => {
  it('(a) camino feliz: PDF en descargos/<empresa>/, solicitud pendiente, filas congeladas y correo corporativo', async () => {
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP, CARGADOR])
    expect(r.estado).toBe('solicitado')

    expect(pdfs()).toHaveLength(1)
    const clave = pdfs()[0]!
    expect(clave).toMatch(/^rrhh-firmas\/descargos\/emp-mpl\/[0-9a-f-]{36}\.pdf$/)
    const bytes = bd.objetos.get(clave)!
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0)

    expect(solicitudes()).toHaveLength(1)
    const s = solicitudes()[0]!
    expect(r.solicitudId).toBe(s.id)
    expect(s).toMatchObject({
      estado: 'pendiente', employee_id: ANA, empresa_id: MPL, proceso_tarea_id: null,
      plantilla_storage_path: clave.slice('rrhh-firmas/'.length), plantilla_sha256: sha(bytes),
      plantilla_version: 2, creada_por_email: 'carlos@mpl.hn',
    })
    expect(s.plantilla_nombre).toBe('Hoja de responsabilidad — Laptop Lenovo V15 G4 (serie PF9XB5A31278)')
    expect(s.plantilla_nombre).toBe(nombreSolicitud([{
      tipo: 'laptop', marca: 'Lenovo', modelo: 'V15 G4', serie: 'PF9XB5A31278', etiquetaIt: 'IT-001',
      condicion: 'buena', asignadoEl: '2026-11-30', accesorios: ['Dell Cargador 65W'],
    }]))

    // El cargador va DENTRO de la laptop, no como otro equipo; los dos quedan vinculados.
    const laptop = vinculos().find(v => v.asset_id === LAPTOP)!
    expect(laptop).toMatchObject({ solicitud_id: s.id, empresa_id: MPL })
    expect(laptop.datos).toMatchObject({
      tipo: 'laptop', marca: 'Lenovo', modelo: 'V15 G4', serie: 'PF9XB5A31278', etiquetaIt: 'IT-001',
      condicion: 'buena', asignadoEl: '2026-11-30', accesorios: ['Dell Cargador 65W'],
    })
    const cargador = vinculos().find(v => v.asset_id === CARGADOR)!
    expect(cargador.datos).toMatchObject({ serie: 'CG1', modelo: 'Cargador 65W', accesorioDe: LAPTOP })
    expect(vinculos()).toHaveLength(2)

    // Datos congelados: cambiar el equipo después no toca la foto.
    tabla('assets').find(a => a.id === LAPTOP)!.serie = 'OTRA'
    expect((vinculos().find(v => v.asset_id === LAPTOP)!.datos as Fila).serie).toBe('PF9XB5A31278')

    expect(bd.enviar).toHaveBeenCalledTimes(1)
    const correo = bd.enviar.mock.calls[0]![0] as { to: string; text: string }
    expect(correo.to).toBe('ana@mpl.hn')
    expect(JSON.stringify(bd.enviar.mock.calls)).not.toContain('gmail')
    expect(correo.text).toContain('Tecnología (IT)')
  })

  it('pedir solo la laptop trae a su cargador (hijo de la persona) como accesorio vinculado', async () => {
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('solicitado')
    expect(vinculos().map(v => v.asset_id).sort()).toEqual([LAPTOP, CARGADOR].sort())
  })

  const vivasDe = (asset: string) => vinculos()
    .filter(v => v.asset_id === asset)
    .map(v => solicitudes().find(s => s.id === v.solicitud_id)!)
    .filter(s => s.estado === 'pendiente' || s.estado === 'firmada')

  it('cargador primero y laptop después: el cargador no se vincula otra vez (una sola hoja viva)', async () => {
    const delCargador = await solicitarHojaEquipos(CTX, ANA, [CARGADOR])
    expect(delCargador.estado).toBe('solicitado')
    expect(vinculos().map(v => v.asset_id)).toEqual([CARGADOR])

    const deLaLaptop = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(deLaLaptop.estado).toBe('solicitado')
    expect(vinculos().filter(v => v.solicitud_id === deLaLaptop.solicitudId).map(v => v.asset_id)).toEqual([LAPTOP])
    const datos = vinculos().find(v => v.asset_id === LAPTOP)!.datos as { accesorios: string[] }
    expect(datos.accesorios).toEqual([])
    expect(vivasDe(CARGADOR)).toHaveLength(1)
    expect(solicitudes().find(s => s.id === delCargador.solicitudId)!.estado).toBe('pendiente')
  })

  it('cargador primero y laptop después con reenviar: se anula la hoja del cargador y la nueva lo cubre', async () => {
    const delCargador = await solicitarHojaEquipos(CTX, ANA, [CARGADOR])
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP], { reenviar: true })
    expect(r.estado).toBe('solicitado')
    expect(solicitudes().find(s => s.id === delCargador.solicitudId)!.estado).toBe('anulada')
    expect(vinculos().filter(v => v.solicitud_id === r.solicitudId).map(v => v.asset_id).sort())
      .toEqual([LAPTOP, CARGADOR].sort())
    expect(vivasDe(CARGADOR)).toHaveLength(1)
  })

  it('un accesorio pedido junto a su principal ya firmado: sale como equipo propio', async () => {
    const monitor = await solicitarHojaEquipos(CTX, ANA, [MONITOR])
    solicitudes().find(s => s.id === monitor.solicitudId)!.estado = 'firmada'
    // El monitor pasa a ser «principal» del cargador solo para este caso.
    tabla('assets').find(a => a.id === CARGADOR)!.parent_id = MONITOR
    const r = await solicitarHojaEquipos(CTX, ANA, [MONITOR, CARGADOR])
    expect(r.estado).toBe('solicitado')
    expect(vinculos().filter(v => v.solicitud_id === r.solicitudId).map(v => v.asset_id)).toEqual([CARGADOR])
  })

  it('(b) sin correo corporativo válido: sin_correo, sin PDF ni solicitud', async () => {
    for (const email of ['', '   ', 'no-es-correo']) {
      tabla('employees')[0]!.email = email
      const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
      expect(r.estado).toBe('sin_correo')
    }
    expect(pdfs()).toEqual([])
    expect(solicitudes()).toEqual([])
    expect(vinculos()).toEqual([])
    expect(bd.enviar).not.toHaveBeenCalled()
  })

  it('(c) segunda llamada con el mismo equipo: ya_existia, sin otro PDF ni solicitud', async () => {
    expect((await solicitarHojaEquipos(CTX, ANA, [LAPTOP])).estado).toBe('solicitado')
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('ya_existia')
    expect(pdfs()).toHaveLength(1)
    expect(solicitudes()).toHaveLength(1)
    expect(bd.enviar).toHaveBeenCalledTimes(1)
  })

  it('una firmada también cuenta como viva; una vencida o anulada no', async () => {
    await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    const s = solicitudes()[0]!
    s.estado = 'firmada'
    expect((await solicitarHojaEquipos(CTX, ANA, [LAPTOP])).estado).toBe('ya_existia')
    expect((await solicitarHojaEquipos(CTX, ANA, [LAPTOP], { reenviar: true })).estado).toBe('ya_existia')
    expect(s.estado).toBe('firmada')

    s.estado = 'pendiente'
    s.caduca_el = new Date(Date.now() - 1000).toISOString()
    expect((await solicitarHojaEquipos(CTX, ANA, [LAPTOP])).estado).toBe('solicitado')
    expect(solicitudes()).toHaveLength(2)
  })

  it('con un equipo ya cubierto y otro nuevo, la hoja nueva lleva solo el nuevo', async () => {
    await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP, MONITOR])
    expect(r.estado).toBe('solicitado')
    expect(vinculos().filter(v => v.solicitud_id === r.solicitudId).map(v => v.asset_id)).toEqual([MONITOR])
  })

  it('(d) reenviar: true con una pendiente: la anterior queda anulada y hay una nueva', async () => {
    const primera = await solicitarHojaEquipos(CTX, ANA, [LAPTOP, MONITOR])
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP], { reenviar: true })
    expect(r.estado).toBe('solicitado')
    expect(r.solicitudId).not.toBe(primera.solicitudId)
    expect(solicitudes().find(s => s.id === primera.solicitudId)!.estado).toBe('anulada')
    expect(solicitudes().find(s => s.id === r.solicitudId)!.estado).toBe('pendiente')
    // La anterior se anuló entera: el monitor, que seguía con Ana, entra en la nueva.
    expect(vinculos().filter(v => v.solicitud_id === r.solicitudId).map(v => v.asset_id).sort())
      .toEqual([LAPTOP, CARGADOR, MONITOR].sort())
    expect(String(solicitudes().find(s => s.id === r.solicitudId)!.plantilla_nombre)).toContain('y 1 más')
    expect(pdfs()).toHaveLength(2)
    expect(bd.enviar).toHaveBeenCalledTimes(2)
  })

  it('reenviar: un hermano de la hoja anulada que ya se devolvió o se retiró no entra en la nueva', async () => {
    tabla('assets').push(equipo('a0000000-0000-4000-8000-000000000005', { type: 'phone', brand: 'Samsung', serie: 'TEL1' }))
    const TEL = 'a0000000-0000-4000-8000-000000000005'
    const primera = await solicitarHojaEquipos(CTX, ANA, [LAPTOP, MONITOR, TEL])
    tabla('assets').find(a => a.id === MONITOR)!.assigned_to_id = null
    tabla('assets').find(a => a.id === TEL)!.status = 'retired'
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP], { reenviar: true })
    expect(r.estado).toBe('solicitado')
    expect(solicitudes().find(s => s.id === primera.solicitudId)!.estado).toBe('anulada')
    expect(vinculos().filter(v => v.solicitud_id === r.solicitudId).map(v => v.asset_id).sort())
      .toEqual([LAPTOP, CARGADOR].sort())
  })

  it('reenviar sin correo no anula la pendiente', async () => {
    const primera = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    tabla('employees')[0]!.email = ''
    expect((await solicitarHojaEquipos(CTX, ANA, [LAPTOP], { reenviar: true })).estado).toBe('sin_correo')
    expect(solicitudes().find(s => s.id === primera.solicitudId)!.estado).toBe('pendiente')
  })

  it('(e) plantilla con un marcador desconocido: error con su nombre y sin PDF subido', async () => {
    tabla('rrhh_plantillas_documento')[1]!.texto = 'Hola {{raro}}\n\n{{equipos}}'
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(r.mensaje).toContain('{{raro}}')
    expect(pdfs()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('sin plantilla activa: error, sin PDF', async () => {
    tabla('rrhh_plantillas_documento')[1]!.activa = false
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(pdfs()).toEqual([])
  })

  const SIN_TEXTO = 'Tu empresa no tiene un texto activo de la hoja de responsabilidad. Cárgalo en Plantillas'
  const textoDeAisa = () => tabla('rrhh_plantillas_documento').unshift({
    id: 'p3', empresa_id: AISA, codigo: 'hoja_responsabilidad_equipos', version: 7,
    titulo: 'Hoja de AISA', texto: 'Texto propio de AISA\n\n{{equipos}}', activa: true,
  })

  it('con dos empresas, cada una con su texto: la hoja de MPL usa el de MPL y nunca el de AISA', async () => {
    textoDeAisa()
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('solicitado')
    expect(solicitudes()[0]!.plantilla_version).toBe(2)
    expect(solicitudes()[0]!.plantilla_nombre).not.toContain('AISA')
  })

  it('con ámbito de varias empresas, la persona de MPL usa el texto de MPL (no falla por tener dos activos)', async () => {
    textoDeAisa()
    const r = await solicitarHojaEquipos({ ...CTX, ambito: ambitoVarias([MPL, AISA]) }, ANA, [LAPTOP])
    expect(r.estado).toBe('solicitado')
    expect(solicitudes()[0]!.plantilla_version).toBe(2)
  })

  it('la empresa sin texto activo propio: mensaje claro, aunque otra empresa sí tenga, sin PDF ni solicitud', async () => {
    textoDeAisa()
    tabla('rrhh_plantillas_documento').find(p => p.id === 'p2')!.activa = false
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(r.mensaje).toBe(SIN_TEXTO)
    expect(pdfs()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('(f) si el correo falla: no_enviado con el mensaje, la solicitud y sus filas quedan, y se puede reenviar', async () => {
    bd.enviar.mockResolvedValue({ error: 'dominio no verificado' })
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('no_enviado')
    expect(r.mensaje).toContain('dominio no verificado')
    expect(solicitudes()).toHaveLength(1)
    expect(r.solicitudId).toBe(solicitudes()[0]!.id)
    expect(solicitudes()[0]!.estado).toBe('pendiente')
    expect(vinculos().map(v => v.asset_id).sort()).toEqual([LAPTOP, CARGADOR].sort())
    expect(pdfs()).toHaveLength(1)
    expect(bd.borrados).toEqual([])

    // Sigue viva: sin reenviar, ya_existia; con reenviar, sale.
    bd.enviar.mockResolvedValue({ success: true })
    expect((await solicitarHojaEquipos(CTX, ANA, [LAPTOP])).estado).toBe('ya_existia')
    const otra = await solicitarHojaEquipos(CTX, ANA, [LAPTOP], { reenviar: true })
    expect(otra.estado).toBe('solicitado')
    expect(solicitudes().find(s => s.id === r.solicitudId)!.estado).toBe('anulada')
  })

  it('una EXCEPCIÓN entre la subida y la solicitud: error y se borra el PDF subido', async () => {
    // `liberarPendientes` lee rrhh_solicitudes_firma después de subir; sin vínculos previos, nada
    // la lee antes.
    bd.falla.lanzaLectura = true
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    espia.mockRestore()
    expect(r.estado).toBe('error')
    expect(bd.borrados).toHaveLength(1)
    expect(pdfs()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('si emitir falla ANTES de crear la solicitud: error y se borra el PDF subido', async () => {
    bd.falla.solicitud = true
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(r.mensaje).toBeTruthy()
    expect(solicitudes()).toEqual([])
    expect(vinculos()).toEqual([])
    expect(pdfs()).toEqual([])
    expect(bd.borrados).toHaveLength(1)
    expect(bd.enviar).not.toHaveBeenCalled()
  })

  it('una EXCEPCIÓN dentro o después del insert de emitir NO borra el PDF de la solicitud viva', async () => {
    bd.enviar.mockRejectedValue(new Error('caída del correo'))
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    espia.mockRestore()
    expect(r.estado).toBe('error')
    expect(solicitudes()).toHaveLength(1)
    expect(solicitudes()[0]!.estado).toBe('pendiente')
    expect(pdfs()).toHaveLength(1)
    expect(bd.borrados).toEqual([])
  })

  describe('la cobertura es de la persona actual (equipo + titular)', () => {
    const BRUNO = '22222222-2222-4222-8222-222222222222'
    beforeEach(() => {
      tabla('employees').push({
        id: BRUNO, empresa_id: MPL, first_name: 'Bruno', last_name: 'Díaz', email: 'bruno@mpl.hn',
      })
    })
    const reasignar = (a: string, a_quien: string) => {
      tabla('assets').find(x => x.id === a)!.assigned_to_id = a_quien
    }

    it('firmada por Ana y reasignada a Bruno: Bruno recibe su hoja y la firmada de Ana no se toca', async () => {
      const deAna = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
      solicitudes().find(s => s.id === deAna.solicitudId)!.estado = 'firmada'
      reasignar(LAPTOP, BRUNO); reasignar(CARGADOR, BRUNO)

      const r = await solicitarHojaEquipos(CTX, BRUNO, [LAPTOP])
      expect(r.estado).toBe('solicitado')
      expect(solicitudes().find(s => s.id === deAna.solicitudId)!.estado).toBe('firmada')
      const nueva = solicitudes().find(s => s.id === r.solicitudId)!
      expect(nueva).toMatchObject({ employee_id: BRUNO, estado: 'pendiente' })
      expect(vinculos().filter(v => v.solicitud_id === r.solicitudId).map(v => v.asset_id).sort())
        .toEqual([LAPTOP, CARGADOR].sort())
    })

    it('pendiente de Ana sobre el equipo y se pide para Bruno: la de Ana se anula y se crea la de Bruno', async () => {
      const deAna = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
      reasignar(LAPTOP, BRUNO); reasignar(CARGADOR, BRUNO)

      const r = await solicitarHojaEquipos(CTX, BRUNO, [LAPTOP])
      expect(r.estado).toBe('solicitado')
      expect(solicitudes().find(s => s.id === deAna.solicitudId)!.estado).toBe('anulada')
      expect(solicitudes().find(s => s.id === r.solicitudId)).toMatchObject({ employee_id: BRUNO, estado: 'pendiente' })
    })

    it('la pendiente de Ana sobre OTRO equipo que sigue con ella no se toca', async () => {
      const deAna = await solicitarHojaEquipos(CTX, ANA, [MONITOR])
      reasignar(LAPTOP, BRUNO); reasignar(CARGADOR, BRUNO)
      const r = await solicitarHojaEquipos(CTX, BRUNO, [LAPTOP])
      expect(r.estado).toBe('solicitado')
      expect(solicitudes().find(s => s.id === deAna.solicitudId)!.estado).toBe('pendiente')
    })

    it('Bruno pidiendo dos veces: la segunda es ya_existia', async () => {
      reasignar(LAPTOP, BRUNO); reasignar(CARGADOR, BRUNO)
      expect((await solicitarHojaEquipos(CTX, BRUNO, [LAPTOP])).estado).toBe('solicitado')
      expect((await solicitarHojaEquipos(CTX, BRUNO, [LAPTOP])).estado).toBe('ya_existia')
    })
  })

  it('si la subida falla: error, sin solicitud', async () => {
    bd.falla.subida = true
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(solicitudes()).toEqual([])
  })

  it('si no se pueden vincular los equipos: la solicitud recién creada se anula y devuelve error', async () => {
    bd.falla.vinculo = true
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(solicitudes()[0]!.estado).toBe('anulada')
  })

  it('sin FIRMA_URL_BASE: error, sin PDF ni solicitud', async () => {
    delete process.env.FIRMA_URL_BASE
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(r.mensaje).toContain('FIRMA_URL_BASE')
    expect(pdfs()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('(h) un equipo de otra empresa que la persona se ignora, aun visible en el ámbito', async () => {
    const ctx = { email: 'carlos@mpl.hn', ambito: ambitoVarias([MPL, AISA]) }
    const r = await solicitarHojaEquipos(ctx, ANA, [AJENO, MONITOR])
    expect(r.estado).toBe('solicitado')
    expect(vinculos().map(v => v.asset_id)).toEqual([MONITOR])
    expect(solicitudes()[0]!.empresa_id).toBe(MPL)
    expect(String(solicitudes()[0]!.plantilla_nombre)).toContain('Monitor LG')

    expect((await solicitarHojaEquipos(ctx, ANA, [AJENO])).estado).toBe('no_aplica')
  })

  it('equipos no asignados a la persona, retirados o inexistentes: no_aplica', async () => {
    tabla('assets').find(a => a.id === MONITOR)!.status = 'retired'
    tabla('assets').find(a => a.id === LAPTOP)!.assigned_to_id = 'otra'
    expect((await solicitarHojaEquipos(CTX, ANA, [LAPTOP, MONITOR, 'no-existe'])).estado).toBe('no_aplica')
    expect((await solicitarHojaEquipos(CTX, ANA, [])).estado).toBe('no_aplica')
    expect(pdfs()).toEqual([])
  })

  it('persona fuera del ámbito: error sin escribir', async () => {
    const r = await solicitarHojaEquipos({ email: 'carlos@mpl.hn', ambito: ambitoUna(AISA) }, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(pdfs()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('nunca lanza: una excepción de la base se vuelve error', async () => {
    const filas = bd.filas
    Object.defineProperty(bd.filas, 'employees', { get: () => { throw new Error('caída') }, configurable: true })
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(r.estado).toBe('error')
    expect(espia).toHaveBeenCalled()
    espia.mockRestore()
    delete (filas as Record<string, unknown>).employees
  })
})

describe('anularHojasPendientesDeEquipos', () => {
  it('(g) anula entera la pendiente que cubre dos equipos al pasar uno, y deja la firmada', async () => {
    const firmada = await solicitarHojaEquipos(CTX, ANA, [MONITOR])
    solicitudes().find(s => s.id === firmada.solicitudId)!.estado = 'firmada'
    const pendiente = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(vinculos().filter(v => v.solicitud_id === pendiente.solicitudId)).toHaveLength(2)

    await anularHojasPendientesDeEquipos(CTX, [CARGADOR, MONITOR])
    expect(solicitudes().find(s => s.id === pendiente.solicitudId)!.estado).toBe('anulada')
    expect(solicitudes().find(s => s.id === firmada.solicitudId)!.estado).toBe('firmada')
  })

  it('sin equipos, o sin solicitudes que los cubran, no escribe ni lanza', async () => {
    await expect(anularHojasPendientesDeEquipos(CTX, [])).resolves.toBeUndefined()
    await expect(anularHojasPendientesDeEquipos(CTX, [LAPTOP])).resolves.toBeUndefined()
    expect(solicitudes()).toEqual([])
  })

  it('una solicitud de otra persona con el mismo equipo (de antes) que ya no está pendiente no se toca', async () => {
    tabla('rrhh_solicitudes_firma').push({ id: 's-vieja', empresa_id: MPL, employee_id: 'otro', estado: 'vencida', caduca_el: futuro() })
    tabla('rrhh_solicitud_equipos').push({ id: 'v1', empresa_id: MPL, solicitud_id: 's-vieja', asset_id: LAPTOP, datos: {} })
    await anularHojasPendientesDeEquipos(CTX, [LAPTOP])
    expect(solicitudes()[0]!.estado).toBe('vencida')
  })

  it('gemela con tipo hoja: una hoja de otra persona que ya no está pendiente no se toca', async () => {
    tabla('rrhh_solicitudes_firma').push({ id: 's-vieja', empresa_id: MPL, employee_id: 'otro', estado: 'vencida', caduca_el: futuro() })
    tabla('rrhh_solicitud_equipos').push({ id: 'v1', empresa_id: MPL, solicitud_id: 's-vieja', asset_id: LAPTOP, tipo: 'hoja', datos: {} })
    await anularHojasPendientesDeEquipos(CTX, [LAPTOP])
    expect(solicitudes()[0]!.estado).toBe('vencida')
  })
})

// ── Constancia de devolución (parte 3) ──────────────────────────────────────────────────────────
const { solicitarConstanciaDevolucion } = await import('./hoja-equipos-server')

describe('solicitarConstanciaDevolucion', () => {
  const TEXTO_DEV = (() => {
    const sql = readFileSync('supabase/migrations/20261210100000_devolucion_equipos.sql', 'utf8')
    return /\$texto\$([\s\S]*?)\$texto\$/.exec(sql)![1]!
  })()
  const BRUNO = '22222222-2222-4222-8222-222222222222'
  const constancias = () => [...bd.objetos.keys()].filter(k => k.startsWith('rrhh-firmas/devoluciones/'))
  const SIN_CORREO = 'La persona no tiene correo personal válido'
  const SIN_TEXTO_DEV = 'Tu empresa no tiene un texto activo de la constancia de devolución. Cárgalo en Plantillas'
  /** Lo que haría IT Manager: lee la fecha de asignación ANTES de liberar, y libera. */
  const liberar = (...ids: string[]) => {
    for (const id of ids) {
      const a = tabla('assets').find(x => x.id === id)!
      a.assigned_to_id = null
      a.assigned_date = null
      a.status = 'available'
    }
  }
  const de = (solicitudId: string | undefined) =>
    vinculos().filter(v => v.solicitud_id === solicitudId).map(v => v.asset_id).sort()
  const solicitud = (id: string | undefined) => solicitudes().find(s => s.id === id)!

  beforeEach(() => {
    tabla('rrhh_plantillas_documento').push({
      id: 'd1', empresa_id: MPL, codigo: 'devolucion_equipos', version: 1,
      titulo: 'Constancia de devolución de equipos', texto: TEXTO_DEV, activa: true,
    })
    tabla('employees').push({
      id: BRUNO, empresa_id: MPL, first_name: 'Bruno', last_name: 'Díaz', email: 'bruno@mpl.hn',
      correo_personal: 'bruno.diaz@gmail.com',
    })
  })

  it('(a) caso feliz: PDF en devoluciones/<empresa>/, correo personal, vínculos tipo devolucion con asignadoEl recibido', async () => {
    liberar(LAPTOP, CARGADOR)
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [
      { id: LAPTOP, asignadoEl: '2026-10-01' }, { id: CARGADOR, asignadoEl: '2026-10-02T15:00:00Z' },
    ])
    expect(r.estado).toBe('solicitado')

    expect(pdfs()).toEqual([])
    expect(constancias()).toHaveLength(1)
    const clave = constancias()[0]!
    expect(clave).toMatch(/^rrhh-firmas\/devoluciones\/emp-mpl\/[0-9a-f-]{36}\.pdf$/)
    const bytes = bd.objetos.get(clave)!
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0)

    expect(solicitudes()).toHaveLength(1)
    const s = solicitudes()[0]!
    expect(r.solicitudId).toBe(s.id)
    expect(s).toMatchObject({
      estado: 'pendiente', employee_id: ANA, empresa_id: MPL, proceso_tarea_id: null,
      plantilla_storage_path: clave.slice('rrhh-firmas/'.length), plantilla_sha256: sha(bytes),
      plantilla_version: 1, creada_por_email: 'carlos@mpl.hn',
    })
    expect(s.plantilla_nombre).toBe('Devolución de equipos: Laptop Lenovo V15 G4 (serie PF9XB5A31278)')

    // (e) El cargador, cuyo principal también va, se imprime dentro de la laptop.
    expect(vinculos()).toHaveLength(2)
    const laptop = vinculos().find(v => v.asset_id === LAPTOP)!
    expect(laptop).toMatchObject({ solicitud_id: s.id, empresa_id: MPL, tipo: 'devolucion' })
    expect(laptop.datos).toMatchObject({
      tipo: 'laptop', marca: 'Lenovo', modelo: 'V15 G4', serie: 'PF9XB5A31278', etiquetaIt: 'IT-001',
      condicion: 'buena', asignadoEl: '2026-10-01', accesorios: ['Dell Cargador 65W'],
    })
    const cargador = vinculos().find(v => v.asset_id === CARGADOR)!
    expect(cargador).toMatchObject({ tipo: 'devolucion' })
    expect(cargador.datos).toMatchObject({ serie: 'CG1', asignadoEl: '2026-10-02', accesorioDe: LAPTOP })

    expect(bd.enviar).toHaveBeenCalledTimes(1)
    const correo = bd.enviar.mock.calls[0]![0] as { to: string; text: string }
    expect(correo.to).toBe('ana.perez@gmail.com')
    expect(JSON.stringify(bd.enviar.mock.calls)).not.toContain('ana@mpl.hn')
    expect(correo.text).toContain('Devolución de equipos')
  })

  it('(b) sin correo personal válido: sin_correo, sin PDF ni solicitud, y nunca usa el corporativo', async () => {
    liberar(LAPTOP)
    for (const correoPersonal of [undefined, null, '', '   ', 'no-es-correo', 'ANA@mpl.hn']) {
      tabla('employees')[0]!.correo_personal = correoPersonal
      const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: '2026-10-01' }])
      expect(r).toEqual({ estado: 'sin_correo', mensaje: SIN_CORREO })
    }
    expect(constancias()).toEqual([])
    expect(solicitudes()).toEqual([])
    expect(vinculos()).toEqual([])
    expect(bd.enviar).not.toHaveBeenCalled()
  })

  it('(c) sin texto activo de la constancia: error que pide cargarlo en Plantillas, aunque haya texto de la hoja', async () => {
    tabla('rrhh_plantillas_documento').find(p => p.id === 'd1')!.activa = false
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r).toEqual({ estado: 'error', mensaje: SIN_TEXTO_DEV })
    expect(constancias()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('(d) equipos de otra empresa, inexistentes o retirados se descartan; sin ninguno válido, no_aplica', async () => {
    const ctx = { email: 'carlos@mpl.hn', ambito: ambitoVarias([MPL, AISA]) }
    tabla('assets').find(a => a.id === MONITOR)!.status = 'retired'
    liberar(LAPTOP)
    const r = await solicitarConstanciaDevolucion(ctx, ANA, [
      { id: AJENO, asignadoEl: null }, { id: MONITOR, asignadoEl: null },
      { id: 'no-existe', asignadoEl: null }, { id: LAPTOP, asignadoEl: '2026-10-01' },
    ])
    expect(r.estado).toBe('solicitado')
    expect(de(r.solicitudId)).toEqual([LAPTOP])

    for (const lista of [
      [{ id: AJENO, asignadoEl: null }, { id: MONITOR, asignadoEl: null }, { id: 'no-existe', asignadoEl: null }],
      [],
    ]) {
      expect((await solicitarConstanciaDevolucion(ctx, ANA, lista)).estado).toBe('no_aplica')
    }
    expect(constancias()).toHaveLength(1)
  })

  it('(e) solo la laptop no arrastra a su cargador; solo el cargador sale como equipo propio', async () => {
    const r1 = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(de(r1.solicitudId)).toEqual([LAPTOP])
    expect((vinculos().find(v => v.asset_id === LAPTOP)!.datos as { accesorios: string[] }).accesorios).toEqual([])

    const r2 = await solicitarConstanciaDevolucion(CTX, BRUNO, [{ id: CARGADOR, asignadoEl: null }])
    expect(r2.estado).toBe('solicitado')
    const cargador = vinculos().find(v => v.solicitud_id === r2.solicitudId)!
    expect(cargador.datos).not.toHaveProperty('accesorioDe')
    expect(solicitud(r2.solicitudId).plantilla_nombre).toBe('Devolución de equipos: Accesorio Dell Cargador 65W (serie CG1)')
  })

  it('(f) una devolución pendiente de la misma persona se anula entera y sus otros equipos entran a la nueva', async () => {
    const vieja = await solicitarConstanciaDevolucion(CTX, ANA, [
      { id: LAPTOP, asignadoEl: '2026-10-01' }, { id: MONITOR, asignadoEl: '2026-09-15' },
    ])
    const deBruno = await solicitarConstanciaDevolucion(CTX, BRUNO, [{ id: LAPTOP, asignadoEl: null }])
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: '2026-10-01' }])
    expect(r.estado).toBe('solicitado')
    expect(solicitud(vieja.solicitudId).estado).toBe('anulada')
    expect(solicitud(r.solicitudId).estado).toBe('pendiente')
    // La de otra persona sobre el mismo equipo no se toca.
    expect(solicitud(deBruno.solicitudId).estado).toBe('pendiente')
    expect(de(r.solicitudId)).toEqual([LAPTOP, MONITOR].sort())
    // El monitor conserva la fecha de asignación con la que se congeló.
    const monitor = vinculos().find(v => v.solicitud_id === r.solicitudId && v.asset_id === MONITOR)!
    expect((monitor.datos as { asignadoEl: string }).asignadoEl).toBe('2026-09-15')
    expect(String(solicitud(r.solicitudId).plantilla_nombre)).toContain('y 1 más')
  })

  it('(f) al reemplazar, emitir sabe que cerró la anterior: si el alta falla, lo dice', async () => {
    const vieja = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    bd.falla.solicitud = true
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r.estado).toBe('error')
    expect(r.mensaje).toContain('sin ningún enlace válido')
    expect(solicitud(vieja.solicitudId).estado).toBe('anulada')
    expect(constancias()).toHaveLength(1)
  })

  it('(g) una devolución FIRMADA previa del mismo equipo no bloquea: sale otra', async () => {
    const firmada = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    solicitud(firmada.solicitudId).estado = 'firmada'
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r.estado).toBe('solicitado')
    expect(r.solicitudId).not.toBe(firmada.solicitudId)
    expect(solicitud(firmada.solicitudId).estado).toBe('firmada')
  })

  it('(h) una hoja pendiente o firmada no cuenta como devolución viva', async () => {
    const hoja = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    const r1 = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r1.estado).toBe('solicitado')
    expect(solicitud(hoja.solicitudId).estado).toBe('pendiente')

    solicitud(hoja.solicitudId).estado = 'firmada'
    const r2 = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r2.estado).toBe('solicitado')
    expect(solicitud(hoja.solicitudId).estado).toBe('firmada')
  })

  it('(h) una devolución no cuenta como cobertura de la hoja: la hoja del mismo equipo sigue emitiéndose', async () => {
    const dev = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    const hoja = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(hoja.estado).toBe('solicitado')
    expect(de(hoja.solicitudId)).toEqual([LAPTOP, CARGADOR].sort())
    expect(vinculos().filter(v => v.solicitud_id === hoja.solicitudId).every(v => v.tipo === 'hoja')).toBe(true)
    expect(solicitud(dev.solicitudId).estado).toBe('pendiente')

    // Firmada tampoco bloquea la hoja; y con reenviar la devolución no se anula.
    solicitud(dev.solicitudId).estado = 'firmada'
    expect((await solicitarHojaEquipos(CTX, ANA, [MONITOR])).estado).toBe('solicitado')
    const otra = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: MONITOR, asignadoEl: null }])
    await solicitarHojaEquipos(CTX, ANA, [MONITOR], { reenviar: true })
    expect(solicitud(otra.solicitudId).estado).toBe('pendiente')
  })

  it('(h) la devolución pendiente de Ana no es una «hoja de otro titular» cuando el equipo pasa a Bruno', async () => {
    const dev = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    for (const id of [LAPTOP, CARGADOR]) tabla('assets').find(a => a.id === id)!.assigned_to_id = BRUNO
    const hoja = await solicitarHojaEquipos(CTX, BRUNO, [LAPTOP])
    expect(hoja.estado).toBe('solicitado')
    expect(solicitud(dev.solicitudId).estado).toBe('pendiente')
  })

  it('(i) anularHojasPendientesDeEquipos no anula una devolución pendiente', async () => {
    const dev = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    const hoja = await solicitarHojaEquipos(CTX, ANA, [MONITOR])
    await anularHojasPendientesDeEquipos(CTX, [LAPTOP, MONITOR])
    expect(solicitud(dev.solicitudId).estado).toBe('pendiente')
    expect(solicitud(hoja.solicitudId).estado).toBe('anulada')
  })

  it('(j) si no se pueden vincular los equipos: la solicitud nueva se anula y devuelve error', async () => {
    bd.falla.vinculo = true
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r.estado).toBe('error')
    expect(r.mensaje).toContain('constancia')
    expect(solicitudes()[0]!.estado).toBe('anulada')
  })

  it('(k) una EXCEPCIÓN tras la subida: error sin lanzar y se borra el PDF subido', async () => {
    bd.falla.lanzaLectura = true
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    espia.mockRestore()
    expect(r.estado).toBe('error')
    expect(bd.borrados).toHaveLength(1)
    expect(bd.borrados[0]).toMatch(/^rrhh-firmas\/devoluciones\//)
    expect(constancias()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('(k) nunca lanza: una excepción de la base o una entrada rara se vuelven un estado', async () => {
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await solicitarConstanciaDevolucion(CTX, ANA, null as unknown as [])).estado).toBe('no_aplica')
    const filas = bd.filas
    Object.defineProperty(bd.filas, 'employees', { get: () => { throw new Error('caída') }, configurable: true })
    const r = await solicitarConstanciaDevolucion(CTX, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r.estado).toBe('error')
    expect(espia).toHaveBeenCalled()
    espia.mockRestore()
    delete (filas as Record<string, unknown>).employees
  })

  it('persona fuera del ámbito: error sin escribir', async () => {
    const r = await solicitarConstanciaDevolucion({ email: 'carlos@mpl.hn', ambito: ambitoUna(AISA) }, ANA, [{ id: LAPTOP, asignadoEl: null }])
    expect(r.estado).toBe('error')
    expect(constancias()).toEqual([])
    expect(solicitudes()).toEqual([])
  })

  it('la hoja sigue escribiendo tipo hoja en sus vínculos', async () => {
    const r = await solicitarHojaEquipos(CTX, ANA, [LAPTOP])
    expect(vinculos().filter(v => v.solicitud_id === r.solicitudId).map(v => v.tipo)).toEqual(['hoja', 'hoja'])
  })
})
