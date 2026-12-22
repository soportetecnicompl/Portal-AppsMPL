import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'

// ── Doble mínimo de supabase: anota cada operación y devuelve lo que el test configura ──
interface Op { tabla: string; op: 'select' | 'insert' | 'update'; valores?: Record<string, unknown> }
const e = vi.hoisted(() => ({
  ops: [] as Op[],
  /** Respuestas de lectura por tabla (lista para `await`, primera fila para `maybeSingle`). */
  filas: {} as Record<string, unknown[]>,
  errorEscritura: null as { message: string; code?: string } | null,
  canEdit: true,
}))

function constructor(tabla: string) {
  let op: Op['op'] = 'select'
  const b: Record<string, unknown> = {}
  const anotar = (valores?: Record<string, unknown>) => { e.ops.push({ tabla, op, valores }) }
  const resultado = () => (op === 'select'
    ? { data: e.filas[tabla] ?? [], error: null }
    : { data: null, error: e.errorEscritura })
  for (const m of ['eq', 'order', 'limit', 'in', 'neq']) b[m] = () => b
  b.select = (..._a: unknown[]) => { if (op === 'select') anotar(); return b }
  b.insert = (v: Record<string, unknown>) => { op = 'insert'; anotar(v); return b }
  b.update = (v: Record<string, unknown>) => { op = 'update'; anotar(v); return b }
  b.maybeSingle = async () => ({ data: (e.filas[tabla] ?? [])[0] ?? null, error: null })
  b.then = (ok: (r: unknown) => unknown, ko?: (x: unknown) => unknown) => Promise.resolve(resultado()).then(ok, ko)
  return b
}

vi.mock('@/lib/supabase/server', () => ({ getSupabase: () => ({ from: (t: string) => constructor(t) }) }))
vi.mock('@/lib/empresas/cliente', () => ({
  clienteConAmbito: () => ({ tabla: (t: string) => constructor(t) }),
}))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('./guard', async () => {
  const { buildPerms } = await import('./permissions')
  const { alcanceTodos } = await import('./alcance')
  const { ambitoUna } = await import('@/lib/empresas/ambito')
  return {
    requireRrhhPerms: async () => ({
      email: 'rrhh@mpl.hn',
      perms: { ...buildPerms('admin_rrhh'), canEdit: e.canEdit },
      alcance: alcanceTodos(),
      ambito: ambitoUna('emp-mpl'),
    }),
  }
})

const { guardarTareaPlantilla, getPlantillaCompleta } = await import('./plantilla-proceso-actions')

const BASE = {
  tipo_proceso: 'onboarding' as const,
  clave: 'entregar_carne',
  titulo: 'Entregar carné',
  carril: 'rrhh' as const,
  clase: 'declarativa' as const,
  orden: 50,
  obligatoria: true,
  ticket_type: '',
  tipo_documento: '',
  dato_requerido: '',
  activo: true,
}
const escrituras = () => e.ops.filter(o => o.op !== 'select')

beforeEach(() => {
  e.ops = []
  e.filas = {}
  e.errorEscritura = null
  e.canEdit = true
})

describe('guardarTareaPlantilla — permisos', () => {
  it('un rol sin canEdit no guarda nada', async () => {
    e.canEdit = false
    const r = await guardarTareaPlantilla(BASE)
    expect(r.ok).toBe(false)
    expect(e.ops).toEqual([])
  })
})

describe('guardarTareaPlantilla — reglas', () => {
  it('rechaza una derivada con clave desconocida', async () => {
    const r = await guardarTareaPlantilla({ ...BASE, clase: 'derivada', carril: 'it', clave: 'inventada' })
    expect(r).toMatchObject({ ok: false })
    expect(escrituras()).toEqual([])
  })

  it('rechaza ticket sin tipo de ticket', async () => {
    const r = await guardarTareaPlantilla({ ...BASE, clase: 'ticket', carril: 'it', ticket_type: '' })
    expect(r).toMatchObject({ ok: false })
    expect(escrituras()).toEqual([])
  })

  it.each(['subida', 'firma'] as const)('rechaza %s sin tipo de documento', async clase => {
    e.filas.rrhh_plantillas_firma = [{ id: 'pf1' }]
    const r = await guardarTareaPlantilla({ ...BASE, clase, tipo_documento: '' })
    expect(r).toMatchObject({ ok: false })
    expect(escrituras()).toEqual([])
  })

  it('rechaza un tipo de documento que no existe', async () => {
    const r = await guardarTareaPlantilla({ ...BASE, clase: 'subida', tipo_documento: 'raro' })
    expect(r).toMatchObject({ ok: false })
  })

  it('crea una declarativa y no toca rrhh_proceso_tareas', async () => {
    const r = await guardarTareaPlantilla(BASE)
    expect(r).toMatchObject({ ok: true })
    const w = escrituras()
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ tabla: 'rrhh_plantilla_tareas', op: 'insert' })
    expect(w[0]!.valores).toMatchObject({
      clave: 'entregar_carne', clase: 'declarativa', ticket_type: '', tipo_documento: '',
      dato_requerido: '', plantilla_firma_id: null,
    })
    expect(e.ops.some(o => o.tabla === 'rrhh_proceso_tareas')).toBe(false)
  })

  it('rechaza crear con una clave que ya existe en ese tipo de proceso', async () => {
    e.filas.rrhh_plantilla_tareas = [{ clave: 'entregar_carne' }]
    const r = await guardarTareaPlantilla(BASE)
    expect(r).toMatchObject({ ok: false })
    expect(escrituras()).toEqual([])
  })

  it('el dato requerido solo vale para subida: se limpia en las demás', async () => {
    await guardarTareaPlantilla({ ...BASE, dato_requerido: 'num_ihss' })
    expect(escrituras()[0]!.valores).toMatchObject({ dato_requerido: '' })
  })

  it('una subida guarda su tipo de documento y su dato', async () => {
    await guardarTareaPlantilla({ ...BASE, clase: 'subida', tipo_documento: 'carnet_ihss', dato_requerido: 'num_ihss' })
    expect(escrituras()[0]!.valores).toMatchObject({ clase: 'subida', tipo_documento: 'carnet_ihss', dato_requerido: 'num_ihss' })
  })

  it('un ticket guarda su tipo y vacía el documento', async () => {
    await guardarTareaPlantilla({ ...BASE, clase: 'ticket', carril: 'it', ticket_type: 'equipo', tipo_documento: 'rtn' })
    expect(escrituras()[0]!.valores).toMatchObject({ ticket_type: 'equipo', tipo_documento: '' })
  })
})

describe('guardarTareaPlantilla — firma', () => {
  const FIRMA = { ...BASE, clase: 'firma' as const, tipo_documento: 'contrato' }

  it('sin documento elegido rechaza y no escribe', async () => {
    e.filas.rrhh_plantillas_firma = [{ id: 'pf-1' }]
    const r = await guardarTareaPlantilla(FIRMA)
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/documento/i) })
    expect(escrituras()).toEqual([])
  })

  it('con un documento que no existe o no está activo rechaza', async () => {
    e.filas.rrhh_plantillas_firma = []
    const r = await guardarTareaPlantilla({ ...FIRMA, plantilla_firma_id: 'pf-x' })
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/no existe o ya no está activo/i) })
    expect(escrituras()).toEqual([])
  })

  it('guarda el documento que se eligió', async () => {
    e.filas.rrhh_plantillas_firma = [{ id: 'pf-2' }]
    const r = await guardarTareaPlantilla({ ...FIRMA, plantilla_firma_id: 'pf-2' })
    expect(r).toMatchObject({ ok: true })
    expect(escrituras()[0]!.valores).toMatchObject({ plantilla_firma_id: 'pf-2' })
  })

  it('no elige por su cuenta: la fuente no ordena plantillas por fecha', () => {
    const f = readFileSync('lib/rrhh/plantilla-proceso-actions.ts', 'utf8')
    expect(f).not.toMatch(/created_at|ámbito de quien edita/)
  })

  it('al pasar de firma a otra clase suelta la plantilla de firma', async () => {
    e.filas.rrhh_plantilla_tareas = [{
      id: 't1', tipo_proceso: 'onboarding', clave: 'contrato_firmado', clase: 'firma', carril: 'rrhh',
      plantilla_firma_id: 'pf-viejo',
    }]
    await guardarTareaPlantilla({ ...BASE, id: 't1', clave: 'contrato_firmado', clase: 'declarativa', plantilla_firma_id: 'pf-viejo' })
    expect(escrituras()[0]!.valores).toMatchObject({ plantilla_firma_id: null })
  })
})

describe('guardarTareaPlantilla — el documento se pide por nombre', () => {
  const FIRMA = { ...BASE, clase: 'firma' as const, tipo_documento: 'contrato', id: 't1' }
  const paso = (doc: Record<string, unknown>) => [{
    id: 't1', tipo_proceso: 'onboarding', clave: BASE.clave, clase: 'firma', carril: 'rrhh',
    plantilla_firma_id: null, plantilla_firma_nombre: null, plantilla_firma_tipo: 'pdf', plantilla_firma_codigo: null, ...doc,
  }]

  it('al cambiar de documento guarda también su nombre, como PDF', async () => {
    e.filas.rrhh_plantilla_tareas = paso({ plantilla_firma_id: 'pf-1', plantilla_firma_nombre: 'Viejo' })
    e.filas.rrhh_plantillas_firma = [{ id: 'pf-2', nombre: 'Nuevo' }]
    await guardarTareaPlantilla({ ...FIRMA, plantilla_firma_id: 'pf-2' })
    expect(escrituras()[0]!.valores).toMatchObject({
      plantilla_firma_id: 'pf-2', plantilla_firma_nombre: 'Nuevo', plantilla_firma_tipo: 'pdf', plantilla_firma_codigo: null,
    })
  })

  it.each([
    ['un texto', { plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_a' }, null],
    ['un PDF por nombre', { plantilla_firma_nombre: 'Reglamento' }, null],
    ['el mismo PDF', { plantilla_firma_id: 'pf-1', plantilla_firma_nombre: 'Reglamento' }, 'pf-1'],
  ])('al editar otra cosa, un paso con %s conserva su documento', async (_n, doc, elegido) => {
    e.filas.rrhh_plantilla_tareas = paso(doc)
    const r = await guardarTareaPlantilla({ ...FIRMA, plantilla_firma_id: elegido })
    expect(r).toMatchObject({ ok: true })
    expect(Object.keys(escrituras()[0]!.valores!).filter(k => k.startsWith('plantilla_firma'))).toEqual([])
  })

  it('al pasar a otra clase suelta id, nombre, tipo y código', async () => {
    e.filas.rrhh_plantilla_tareas = paso({ plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_a' })
    await guardarTareaPlantilla({ ...BASE, id: 't1' })
    expect(escrituras()[0]!.valores).toMatchObject({
      plantilla_firma_id: null, plantilla_firma_nombre: null, plantilla_firma_tipo: 'pdf', plantilla_firma_codigo: null,
    })
  })
})

describe('getPlantillasFirmaActivas', () => {
  it('lee solo id y nombre', async () => {
    e.filas.rrhh_plantillas_firma = [{ id: 'a', nombre: 'Contrato' }]
    const { getPlantillasFirmaActivas } = await import('./plantilla-proceso-actions')
    expect(await getPlantillasFirmaActivas()).toEqual([{ id: 'a', nombre: 'Contrato' }])
  })
})

describe('guardarTareaPlantilla — editar', () => {
  const EXISTENTE = {
    id: 't1', tipo_proceso: 'onboarding', clave: 'induccion', clase: 'declarativa', carril: 'rrhh', plantilla_firma_id: null,
  }

  it('la clave de un paso existente no cambia', async () => {
    e.filas.rrhh_plantilla_tareas = [EXISTENTE]
    const r = await guardarTareaPlantilla({ ...BASE, id: 't1', clave: 'otra_clave' })
    expect(r).toMatchObject({ ok: false })
    expect(escrituras()).toEqual([])
  })

  it('un id que no existe no guarda', async () => {
    e.filas.rrhh_plantilla_tareas = []
    const r = await guardarTareaPlantilla({ ...BASE, id: 'nope' })
    expect(r).toMatchObject({ ok: false })
  })

  it('una derivada existente no cambia de clase ni de carril', async () => {
    e.filas.rrhh_plantilla_tareas = [{
      id: 't2', tipo_proceso: 'onboarding', clave: 'expediente_completo', clase: 'derivada', carril: 'rrhh', plantilla_firma_id: null,
    }]
    const r = await guardarTareaPlantilla({ ...BASE, id: 't2', clave: 'expediente_completo', clase: 'declarativa' })
    expect(r).toMatchObject({ ok: false })
    expect(escrituras()).toEqual([])
  })

  it('una derivada existente deja editar título, orden, activo y obligatoria', async () => {
    e.filas.rrhh_plantilla_tareas = [{
      id: 't2', tipo_proceso: 'onboarding', clave: 'expediente_completo', clase: 'derivada', carril: 'rrhh', plantilla_firma_id: null,
    }]
    const r = await guardarTareaPlantilla({
      ...BASE, id: 't2', clave: 'expediente_completo', clase: 'derivada', carril: 'rrhh',
      titulo: 'Ficha lista', orden: 5, activo: false, obligatoria: false,
    })
    expect(r).toMatchObject({ ok: true })
    expect(escrituras()[0]).toMatchObject({ op: 'update' })
    expect(escrituras()[0]!.valores).toMatchObject({ titulo: 'Ficha lista', orden: 5, activo: false, obligatoria: false })
  })

  it('no cambia el tipo de proceso de un paso existente', async () => {
    e.filas.rrhh_plantilla_tareas = [EXISTENTE]
    const r = await guardarTareaPlantilla({ ...BASE, id: 't1', clave: 'induccion', tipo_proceso: 'offboarding' })
    expect(r).toMatchObject({ ok: false })
  })
})

describe('getPlantillaCompleta', () => {
  it('lee con columnas explícitas e incluye las inactivas', () => {
    const f = readFileSync('lib/rrhh/plantilla-proceso-actions.ts', 'utf8')
    expect(f).not.toMatch(/select\(\s*['"`]\*/)
    const i = f.indexOf('export async function getPlantillaCompleta')
    expect(i).toBeGreaterThan(-1)
    const cuerpo = f.slice(i, f.indexOf('\nexport async function ', i + 1) === -1 ? undefined : f.indexOf('\nexport async function ', i + 1))
    expect(cuerpo).not.toContain(".eq('activo'")
  })

  it('devuelve las filas', async () => {
    e.filas.rrhh_plantilla_tareas = [{ id: 'a', clave: 'x' }]
    expect(await getPlantillaCompleta('onboarding')).toEqual([{ id: 'a', clave: 'x' }])
  })
})
