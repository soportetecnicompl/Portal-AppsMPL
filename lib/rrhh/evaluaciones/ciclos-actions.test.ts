import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { ambitoUna, ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { doble } from '../pulse/doble-supabase'

const m = vi.hoisted(() => ({
  ErrorRrhh: class ErrorRrhh extends Error {
    constructor(public readonly motivo: string, mensaje: string) { super(mensaje) }
  },
  role: 'admin_rrhh',
  ambito: null as unknown,
  falloGuard: null as Error | null,
  falloUpsert: new Map<string, string>(),
  revalidatePath: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  // Como supabaseFalso, pero el UPSERT de una tabla puede fallar (la carrera con el banco, una caída);
  // los borrados previos de lo que dejó un intento anterior no fallan.
  return {
    getSupabase: () => ({
      ...supabaseFalso,
      from: (tabla: string) => {
        const b = supabaseFalso.from(tabla)
        const upsert = b.upsert.bind(b)
        const then = b.then.bind(b)
        let esUpsert = false
        b.upsert = ((...args: Parameters<typeof b.upsert>) => { esUpsert = true; return upsert(...args) }) as typeof b.upsert
        b.then = ((ok?: (r: unknown) => unknown, ko?: (e: unknown) => unknown) =>
          esUpsert && m.falloUpsert.has(tabla)
            ? Promise.resolve({ data: null, error: { message: m.falloUpsert.get(tabla)! } }).then(ok, ko)
            : then(ok, ko)) as typeof b.then
        return b
      },
    }),
  }
})
vi.mock('@/lib/rrhh/guard', () => ({
  ErrorRrhh: m.ErrorRrhh,
  requireRrhhPerms: async () => {
    if (m.falloGuard) throw m.falloGuard
    return {
      email: 'rrhh@mpl.hn', perms: { role: m.role }, alcance: { tipo: 'todos' }, ambito: m.ambito,
      empresas: [], puedeVerConsolidado: false,
    }
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }))

const a = await import('./ciclos-actions')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'
const CICLO = '51515151-5151-4515-8515-515151515151'
const CICLO_ABIERTO = '52525252-5252-4525-8525-525252525252'
const SIN_PERMISO = { ok: false, error: 'Solo RRHH administra las evaluaciones' }
const ENTRADA = { nombre: 'Evaluación 2026', inicio: '2026-12-01', cierre: '2026-12-31', empresaIds: [EMP] }

const ciclo = (extra: Record<string, unknown> = {}) => ({
  id: CICLO, empresa_id: EMP, nombre: 'Evaluación 2026', inicio: '2026-12-01', cierre: '2099-12-31',
  estado: 'borrador', abierto_el: null, cerrado_el: null, created_at: '2026-11-01T00:00:00Z', ...extra,
})
const seccion = (id: string, extra: Record<string, unknown> = {}) => (
  { id, empresa_id: EMP, nombre: 'Liderazgo', orden: 2, activo: true, ...extra }
)
const pregunta = (id: string, seccion_id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, seccion_id, orden: 3, activo: true,
  aplica_auto: true, aplica_lider: true, aplica_equipo: true, ...extra,
})
const version = (id: string, pregunta_id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, pregunta_id, version: 1, texto: 'Comunica con claridad', texto_otro: '',
  tipo: 'escala5', niveles: [], obligatoria: true, permite_sin_info: false, ...extra,
})
const emp = (id: string, jefe_id: string | null, extra: Record<string, unknown> = {}) => (
  { id, jefe_id, email: `${id}@mpl.hn`, estado_laboral: 'activo', empresa_id: EMP, ...extra }
)
const asig = (tipo: string, evaluador_id: string, evaluado_id: string, extra: Record<string, unknown> = {}) => (
  { ciclo_id: CICLO, empresa_id: EMP, tipo, evaluador_id, evaluado_id, estado: 'pendiente', ...extra }
)

/** Un banco con una sección activa y una pregunta activa que aplica a los tres tipos. */
function cargarBanco(opts: { aplicaLider?: boolean } = {}) {
  doble.lecturas.set('rrhh_eval_secciones', { data: [seccion('s1')], error: null })
  doble.lecturas.set('rrhh_eval_preguntas', {
    data: [pregunta('p1', 's1', { aplica_lider: opts.aplicaLider ?? true })], error: null,
  })
  doble.lecturas.set('rrhh_eval_pregunta_versiones', { data: [version('v1', 'p1')], error: null })
}
const cargarCiclo = (...filas: Record<string, unknown>[]) => (
  doble.lecturas.set('rrhh_eval_ciclos', { data: filas, error: null })
)
const cargarEquipo = (...filas: Record<string, unknown>[]) => (
  doble.lecturas.set('employees', { data: filas, error: null })
)
const equipoABC = () => cargarEquipo(emp('A', null), emp('B', 'A'), emp('C', 'A'))
const escritasEn = (tabla: string) => doble.escriturasHechas().filter(w => w.tabla === tabla)

function todasLasAcciones() {
  return Promise.all([
    a.crearCiclo(ENTRADA), a.abrirCiclo(CICLO), a.sincronizarAsignaciones(CICLO), a.cerrarCiclo(CICLO),
  ])
}

beforeEach(() => {
  doble.reiniciar()
  m.role = 'admin_rrhh'
  m.ambito = ambitoUna(EMP) as Ambito
  m.falloGuard = null
  m.falloUpsert.clear()
  m.revalidatePath.mockClear()
})

describe('crearCiclo', () => {
  it('crearCiclo rechaza fechas con cierre anterior a inicio y nombre vacío', async () => {
    const r1 = await a.crearCiclo({ ...ENTRADA, inicio: '2026-12-31', cierre: '2026-12-01' })
    expect(r1.ok).toBe(false)
    expect(!r1.ok && r1.error).toMatch(/cierre/i)
    const r2 = await a.crearCiclo({ ...ENTRADA, nombre: '   ' })
    expect(r2).toEqual({ ok: false, error: 'Escribe el nombre del ciclo' })
    const r3 = await a.crearCiclo({ ...ENTRADA, nombre: 'x'.repeat(121) })
    expect(r3.ok).toBe(false)
    const r4 = await a.crearCiclo({ ...ENTRADA, inicio: '2026-02-30' })
    expect(r4.ok).toBe(false)
    expect(doble.anotaciones).toEqual([])
  })

  it('crearCiclo no lanza con una entrada de tipos equivocados', async () => {
    for (const entrada of [null, 'x', 7, [], { ...ENTRADA, empresaIds: 'emp-mpl' }, { ...ENTRADA, empresaIds: [] },
      { ...ENTRADA, empresaIds: [5] }, { ...ENTRADA, nombre: 5 }, { ...ENTRADA, inicio: undefined }]) {
      const r = await a.crearCiclo(entrada as never)
      expect(r.ok).toBe(false)
    }
    expect(doble.anotaciones).toEqual([])
  })

  it('crearCiclo con dos empresas crea dos ciclos borrador, uno por empresa, con el mismo nombre', async () => {
    m.ambito = ambitoVarias([EMP, OTRA])
    const r = await a.crearCiclo({ ...ENTRADA, nombre: '  Evaluación 2026 ', empresaIds: [EMP, OTRA, EMP] })
    expect(r).toEqual({ ok: true, ids: ['nuevo', 'nuevo'] })
    const altas = doble.de('rrhh_eval_ciclos', 'insert')
    expect(altas).toHaveLength(2)
    expect(altas.map(x => x.payload)).toEqual([
      { nombre: 'Evaluación 2026', inicio: '2026-12-01', cierre: '2026-12-31', estado: 'borrador', creado_por: 'rrhh@mpl.hn', empresa_id: EMP },
      { nombre: 'Evaluación 2026', inicio: '2026-12-01', cierre: '2026-12-31', estado: 'borrador', creado_por: 'rrhh@mpl.hn', empresa_id: OTRA },
    ])
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })

  it('crearCiclo rechaza una empresa a la que el usuario no tiene alcance', async () => {
    const r = await a.crearCiclo({ ...ENTRADA, empresaIds: [EMP, OTRA] })
    expect(r).toEqual({ ok: false, error: 'No tienes acceso a una de las empresas elegidas' })
    expect(doble.anotaciones).toEqual([])
    // También dentro de un consolidado: solo las empresas del ámbito.
    m.ambito = ambitoVarias([EMP, OTRA])
    const r2 = await a.crearCiclo({ ...ENTRADA, empresaIds: ['emp-acc'] })
    expect(r2.ok).toBe(false)
    expect(doble.anotaciones).toEqual([])
  })

  it('crearCiclo no filtra el detalle de la base cuando el alta falla', async () => {
    m.ambito = ambitoVarias([EMP, OTRA])
    doble.escrituras.set('rrhh_eval_ciclos', { data: null, error: { message: 'boom interno' } })
    const r = await a.crearCiclo({ ...ENTRADA, empresaIds: [EMP, OTRA] })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).not.toContain('boom')
    expect(doble.de('rrhh_eval_ciclos', 'insert')).toHaveLength(1)
  })
})

describe('abrirCiclo', () => {
  it('abrirCiclo copia solo preguntas activas de secciones activas y guarda el nombre y orden de la sección en la copia', async () => {
    cargarCiclo(ciclo())
    doble.lecturas.set('rrhh_eval_secciones', {
      data: [seccion('s1'), seccion('s2', { nombre: 'Apagada', orden: 5, activo: false })], error: null,
    })
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [
        pregunta('p1', 's1'),
        pregunta('p2', 's1', { activo: false }),
        pregunta('p3', 's2'),
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', {
      data: [version('v1', 'p1'), version('v2', 'p2'), version('v3', 'p3')], error: null,
    })
    equipoABC()
    const r = await a.abrirCiclo(CICLO)
    expect(r.ok).toBe(true)
    const copias = doble.de('rrhh_eval_ciclo_preguntas', 'upsert')
    expect(copias).toHaveLength(1)
    expect(copias[0]!.payload).toEqual([{
      ciclo_id: CICLO, version_id: 'v1', seccion_nombre: 'Liderazgo', seccion_orden: 2, orden: 3,
      aplica_auto: true, aplica_lider: true, aplica_equipo: true, empresa_id: EMP,
    }])
    expect(copias[0]!.filtros).toEqual(expect.arrayContaining(['onConflict:ciclo_id,version_id', 'ignoreDuplicates']))
  })

  it('abrirCiclo genera 1 auto por participante y líder/equipo por cada pareja válida (7 asignaciones con A, B y C)', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    equipoABC()
    const r = await a.abrirCiclo(CICLO)
    expect(r).toEqual({ ok: true, asignaciones: 7 })
    const altas = doble.de('rrhh_eval_asignaciones', 'upsert')
    const filas = altas.flatMap(x => x.payload as Record<string, unknown>[])
    expect(filas).toHaveLength(7)
    expect(filas.filter(f => f.tipo === 'auto')).toHaveLength(3)
    expect(filas).toContainEqual({ ciclo_id: CICLO, tipo: 'lider', evaluador_id: 'B', evaluado_id: 'A', empresa_id: EMP })
    expect(filas).toContainEqual({ ciclo_id: CICLO, tipo: 'equipo', evaluador_id: 'A', evaluado_id: 'C', empresa_id: EMP })
    for (const x of altas) {
      expect(x.filtros).toEqual(expect.arrayContaining(['onConflict:ciclo_id,tipo,evaluador_id,evaluado_id', 'ignoreDuplicates']))
    }
  })

  it('abrirCiclo no incluye inactivos ni empleados sin correo ni al jefe de otra empresa', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    cargarEquipo(
      emp('A', null), emp('B', 'A'),
      emp('C', 'A', { estado_laboral: 'inactivo' }),
      emp('D', 'A', { email: '' }),
      emp('E', 'A', { email: null }),
      emp('F', 'X-otra-empresa'),
      emp('X-otra-empresa', null, { empresa_id: OTRA }),
    )
    const r = await a.abrirCiclo(CICLO)
    expect(r).toEqual({ ok: true, asignaciones: 5 })
    const filas = doble.de('rrhh_eval_asignaciones', 'upsert').flatMap(x => x.payload as Record<string, unknown>[])
    expect(filas.filter(f => f.tipo === 'auto').map(f => f.evaluador_id)).toEqual(['A', 'B', 'F'])
    expect(filas.filter(f => f.tipo !== 'auto')).toEqual([
      { ciclo_id: CICLO, tipo: 'lider', evaluador_id: 'B', evaluado_id: 'A', empresa_id: EMP },
      { ciclo_id: CICLO, tipo: 'equipo', evaluador_id: 'A', evaluado_id: 'B', empresa_id: EMP },
    ])
    // Lo pide a la base también (el filtro en memoria es el segundo cerrojo, no el primero).
    const lectura = doble.de('employees', 'select')[0]!
    expect(lectura.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, 'eq:estado_laboral=activo']))
  })

  it('abrirCiclo rechaza si ya hay un ciclo abierto en la empresa, sin copiar ni insertar nada', async () => {
    cargarCiclo(ciclo(), ciclo({ id: CICLO_ABIERTO, estado: 'abierto' }), ciclo({ id: 'otra', empresa_id: OTRA, estado: 'abierto' }))
    cargarBanco()
    equipoABC()
    const r = await a.abrirCiclo(CICLO)
    expect(r).toEqual({ ok: false, error: 'Ya hay un ciclo abierto en esta empresa: ciérralo antes de abrir otro' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('abrirCiclo rechaza con el nombre del tipo cuando no hay preguntas para «líder», sin copiar ni insertar nada', async () => {
    cargarCiclo(ciclo())
    cargarBanco({ aplicaLider: false })
    equipoABC()
    const r = await a.abrirCiclo(CICLO)
    expect(r).toEqual({ ok: false, error: 'No hay preguntas activas para evaluar al líder' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('abrirCiclo no pide preguntas de un tipo que no aparece en las asignaciones', async () => {
    cargarCiclo(ciclo())
    cargarBanco({ aplicaLider: false })
    cargarEquipo(emp('A', null), emp('B', null))
    const r = await a.abrirCiclo(CICLO)
    expect(r).toEqual({ ok: true, asignaciones: 2 })
  })

  it('abrirCiclo rechaza abrir sin participantes o con la fecha de cierre ya pasada, sin escribir', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    cargarEquipo(emp('A', null, { estado_laboral: 'inactivo' }))
    expect((await a.abrirCiclo(CICLO)).ok).toBe(false)
    cargarCiclo(ciclo({ cierre: '2000-01-01' }))
    equipoABC()
    const r = await a.abrirCiclo(CICLO)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/cierre/i)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('abrirCiclo reintentado tras una falla simulada al insertar asignaciones no duplica copias ni asignaciones y termina abierto', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    equipoABC()
    m.falloUpsert.set('rrhh_eval_asignaciones', 'connection reset')

    const primero = await a.abrirCiclo(CICLO)
    expect(primero.ok).toBe(false)
    expect(!primero.ok && primero.error).not.toContain('connection reset')
    // La marca de abierto es la ÚLTIMA escritura: sin ella el ciclo sigue en borrador y se puede reintentar.
    expect(escritasEn('rrhh_eval_ciclos')).toEqual([])

    m.falloUpsert.clear()
    const segundo = await a.abrirCiclo(CICLO)
    expect(segundo).toEqual({ ok: true, asignaciones: 7 })

    // Las dos pasadas escriben lo mismo y siempre con el upsert que ignora lo ya insertado.
    // (Cada pasada empieza borrando lo que dejó la anterior; aquí se miran solo los upserts.)
    const copias = doble.de('rrhh_eval_ciclo_preguntas', 'upsert')
    expect(copias).toHaveLength(2)
    expect(copias.every(c => c.op === 'upsert' && c.filtros.includes('ignoreDuplicates'))).toBe(true)
    expect(copias[0]!.payload).toEqual(copias[1]!.payload)
    const altas = doble.de('rrhh_eval_asignaciones', 'upsert')
    expect(altas.every(c => c.filtros.includes('ignoreDuplicates'))).toBe(true)
    expect(altas[0]!.payload).toEqual(altas[altas.length - 1]!.payload)
    // Y solo después de todo, el ciclo pasa a abierto.
    const marcas = escritasEn('rrhh_eval_ciclos')
    expect(marcas).toHaveLength(1)
    expect(marcas[0]!.op).toBe('update')
    expect(marcas[0]!.payload).toEqual({ estado: 'abierto', abierto_el: expect.any(String) })
    expect(marcas[0]!.filtros).toEqual(expect.arrayContaining([`eq:id=${CICLO}`, 'eq:estado=borrador']))
    const orden = doble.anotaciones.filter(x => x.op !== 'select').map(x => `${x.tabla}:${x.op}`)
    expect(orden[orden.length - 1]).toBe('rrhh_eval_ciclos:update')
  })

  it('abrirCiclo en la primera apertura (sin nada que borrar) limpia con borrados acotados al ciclo y abre', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    equipoABC()
    expect(await a.abrirCiclo(CICLO)).toEqual({ ok: true, asignaciones: 7 })
    const orden = doble.anotaciones.filter(x => x.op !== 'select').map(x => `${x.tabla}:${x.op}`)
    expect(orden).toEqual([
      'rrhh_eval_asignaciones:delete', 'rrhh_eval_ciclo_preguntas:delete',
      'rrhh_eval_ciclo_preguntas:upsert', 'rrhh_eval_asignaciones:upsert', 'rrhh_eval_ciclos:update',
    ])
    for (const d of doble.anotaciones.filter(x => x.op === 'delete')) {
      expect(d.filtros).toEqual(expect.arrayContaining([`eq:ciclo_id=${CICLO}`, `eq:empresa_id=${EMP}`]))
    }
  })

  it('abrirCiclo reintentado con el banco y el padrón cambiados deja solo lo vigente: borra lo viejo antes de copiar y abre al final', async () => {
    cargarCiclo(ciclo())
    equipoABC()
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion('s1')], error: null })
    doble.lecturas.set('rrhh_eval_preguntas', { data: [pregunta('p1', 's1'), pregunta('p2', 's1', { orden: 4 })], error: null })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', { data: [version('v1', 'p1'), version('v2', 'p2')], error: null })
    m.falloUpsert.set('rrhh_eval_asignaciones', 'connection reset')
    expect((await a.abrirCiclo(CICLO)).ok).toBe(false)

    // Antes del reintento: p1 tiene una versión nueva, p2 se desactiva y C deja de ser participante.
    doble.reiniciar()
    m.falloUpsert.clear()
    cargarCiclo(ciclo())
    cargarEquipo(emp('A', null), emp('B', 'A'), emp('C', 'A', { estado_laboral: 'inactivo' }))
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion('s1')], error: null })
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [pregunta('p1', 's1'), pregunta('p2', 's1', { orden: 4, activo: false })], error: null,
    })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', {
      data: [version('v1', 'p1'), version('v1b', 'p1', { version: 2 }), version('v2', 'p2')], error: null,
    })
    expect(await a.abrirCiclo(CICLO)).toEqual({ ok: true, asignaciones: 4 })

    const escrituras = doble.anotaciones.filter(x => x.op !== 'select')
    const orden = escrituras.map(x => `${x.tabla}:${x.op}`)
    expect(orden).toEqual([
      'rrhh_eval_asignaciones:delete', 'rrhh_eval_ciclo_preguntas:delete',
      'rrhh_eval_ciclo_preguntas:upsert', 'rrhh_eval_asignaciones:upsert', 'rrhh_eval_ciclos:update',
    ])
    expect(escrituras.filter(x => x.op === 'delete').every(x => x.filtros.includes(`eq:ciclo_id=${CICLO}`))).toBe(true)
    // Solo el conjunto vigente: la versión nueva de p1, nada de p2, y nadie de C.
    const copias = doble.de('rrhh_eval_ciclo_preguntas', 'upsert')[0]!.payload as { version_id: string }[]
    expect(copias.map(c => c.version_id)).toEqual(['v1b'])
    const filas = doble.de('rrhh_eval_asignaciones', 'upsert')[0]!.payload as { evaluador_id: string; evaluado_id: string }[]
    expect(filas.some(f => f.evaluador_id === 'C' || f.evaluado_id === 'C')).toBe(false)
  })

  it('abrirCiclo rechazado (otro ciclo abierto, tipo sin preguntas, sin participantes) no borra nada', async () => {
    cargarBanco()
    equipoABC()
    cargarCiclo(ciclo(), ciclo({ id: CICLO_ABIERTO, estado: 'abierto' }))
    expect((await a.abrirCiclo(CICLO)).ok).toBe(false)
    cargarCiclo(ciclo())
    cargarBanco({ aplicaLider: false })
    expect((await a.abrirCiclo(CICLO)).ok).toBe(false)
    cargarBanco()
    cargarEquipo()
    expect((await a.abrirCiclo(CICLO)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('abrirCiclo explica que el banco cambió si la versión copiada se retiró a mitad de camino', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    equipoABC()
    m.falloUpsert.set('rrhh_eval_ciclo_preguntas', 'insert or update on table "rrhh_eval_ciclo_preguntas" violates foreign key constraint "rrhh_eval_ciclo_preguntas_version_id_fkey"')
    const r = await a.abrirCiclo(CICLO)
    expect(r).toEqual({ ok: false, error: 'El banco de preguntas cambió mientras se abría el ciclo; vuelve a intentarlo.' })
    expect(escritasEn('rrhh_eval_asignaciones').every(w => w.op === 'delete')).toBe(true)
    expect(escritasEn('rrhh_eval_ciclos')).toEqual([])
  })

  it('abrirCiclo explica que ya hay un ciclo abierto si la base lo impide al marcarlo', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    equipoABC()
    doble.escrituras.set('rrhh_eval_ciclos', {
      data: null, error: { message: 'duplicate key value violates unique constraint "rrhh_eval_ciclos_un_abierto_uq"' },
    })
    const r = await a.abrirCiclo(CICLO)
    expect(r).toEqual({ ok: false, error: 'Ya hay un ciclo abierto en esta empresa: ciérralo antes de abrir otro' })
  })

  it('abrirCiclo sobre un ciclo ya abierto o cerrado devuelve error y no escribe', async () => {
    cargarBanco()
    equipoABC()
    for (const estado of ['abierto', 'cerrado']) {
      cargarCiclo(ciclo({ estado }))
      const r = await a.abrirCiclo(CICLO)
      expect(r).toEqual({ ok: false, error: 'Solo se abre un ciclo en borrador' })
    }
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('abrirCiclo con un id inválido o de otra empresa es "no existe"', async () => {
    cargarBanco()
    equipoABC()
    cargarCiclo(ciclo({ empresa_id: OTRA }))
    expect(await a.abrirCiclo(CICLO)).toEqual({ ok: false, error: 'Ese ciclo no existe' })
    expect((await a.abrirCiclo('no-es-uuid')).ok).toBe(false)
    expect((await a.abrirCiclo(null as never)).ok).toBe(false)
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('sincronizarAsignaciones', () => {
  function cicloAbiertoConAsignaciones() {
    cargarCiclo(ciclo({ estado: 'abierto' }))
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
      data: [{ ciclo_id: CICLO, empresa_id: EMP, aplica_auto: true, aplica_lider: true, aplica_equipo: true }],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asig('auto', 'A', 'A', { estado: 'enviada' }), asig('auto', 'B', 'B'), asig('auto', 'C', 'C'),
        asig('lider', 'B', 'A', { estado: 'en_curso' }), asig('lider', 'C', 'A'),
        asig('equipo', 'A', 'B'), asig('equipo', 'A', 'C'),
      ],
      error: null,
    })
  }

  it('sincronizarAsignaciones agrega la autoevaluación de quien se activó después y las del nuevo par persona/jefe, y no toca las existentes ni sus estados', async () => {
    cicloAbiertoConAsignaciones()
    cargarEquipo(emp('A', null), emp('B', 'A'), emp('C', 'A'), emp('D', 'A'))
    const r = await a.sincronizarAsignaciones(CICLO)
    expect(r).toEqual({ ok: true, nuevas: 3 })
    const altas = doble.de('rrhh_eval_asignaciones', 'upsert')
    expect(altas).toHaveLength(1)
    expect(altas[0]!.payload).toEqual([
      { ciclo_id: CICLO, tipo: 'auto', evaluador_id: 'D', evaluado_id: 'D', empresa_id: EMP },
      { ciclo_id: CICLO, tipo: 'lider', evaluador_id: 'D', evaluado_id: 'A', empresa_id: EMP },
      { ciclo_id: CICLO, tipo: 'equipo', evaluador_id: 'A', evaluado_id: 'D', empresa_id: EMP },
    ])
    expect(altas[0]!.filtros).toEqual(expect.arrayContaining(['onConflict:ciclo_id,tipo,evaluador_id,evaluado_id', 'ignoreDuplicates']))
    // Nada más: ni update, ni delete, ni sobre el ciclo.
    expect(doble.escriturasHechas()).toHaveLength(1)
  })

  it('sincronizarAsignaciones sin novedades devuelve 0 y no escribe', async () => {
    cicloAbiertoConAsignaciones()
    equipoABC()
    expect(await a.sincronizarAsignaciones(CICLO)).toEqual({ ok: true, nuevas: 0 })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('sincronizarAsignaciones no crea asignaciones de un tipo para el que el ciclo no copió preguntas', async () => {
    cicloAbiertoConAsignaciones()
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
      data: [{ ciclo_id: CICLO, empresa_id: EMP, aplica_auto: true, aplica_lider: false, aplica_equipo: true }],
      error: null,
    })
    cargarEquipo(emp('A', null), emp('B', 'A'), emp('C', 'A'), emp('D', 'A'))
    const r = await a.sincronizarAsignaciones(CICLO)
    expect(r).toEqual({ ok: false, error: 'No hay preguntas activas para evaluar al líder' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('sincronizarAsignaciones en un ciclo cerrado devuelve error', async () => {
    for (const estado of ['cerrado', 'borrador']) {
      cargarCiclo(ciclo({ estado }))
      equipoABC()
      const r = await a.sincronizarAsignaciones(CICLO)
      expect(r).toEqual({ ok: false, error: 'Solo se sincroniza un ciclo abierto' })
    }
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('cerrarCiclo', () => {
  it('cerrarCiclo pasa abierto a cerrado con cerrado_el; sobre un ciclo ya cerrado devuelve error sin escribir', async () => {
    cargarCiclo(ciclo({ estado: 'abierto' }))
    expect(await a.cerrarCiclo(CICLO)).toEqual({ ok: true })
    const marcas = doble.de('rrhh_eval_ciclos', 'update')
    expect(marcas).toHaveLength(1)
    expect(marcas[0]!.payload).toEqual({ estado: 'cerrado', cerrado_el: expect.any(String) })
    expect(marcas[0]!.filtros).toEqual(expect.arrayContaining([`eq:id=${CICLO}`, 'eq:estado=abierto']))
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')

    doble.reiniciar()
    cargarCiclo(ciclo({ estado: 'cerrado' }))
    expect(await a.cerrarCiclo(CICLO)).toEqual({ ok: false, error: 'Ese ciclo ya está cerrado' })
    cargarCiclo(ciclo({ estado: 'borrador' }))
    expect(await a.cerrarCiclo(CICLO)).toEqual({ ok: false, error: 'Solo se cierra un ciclo abierto' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('permisos y ámbito', () => {
  it('toda acción rechaza a quien no administra y a un ámbito consolidado', async () => {
    cargarCiclo(ciclo())
    cargarBanco()
    equipoABC()
    for (const role of ['analista_rrhh', 'jefatura', 'colaborador', 'auditor']) {
      m.role = role
      for (const r of await todasLasAcciones()) expect(r).toEqual(SIN_PERMISO)
    }
    expect(doble.anotaciones).toEqual([])

    m.role = 'admin_rrhh'
    m.ambito = ambitoVarias([EMP, OTRA])
    const [, abrir, sincronizar, cerrar] = await todasLasAcciones()
    const consolidado = { ok: false, error: 'Elige una empresa: en el consolidado no se abren ni se cierran ciclos' }
    expect(abrir).toEqual(consolidado)
    expect(sincronizar).toEqual(consolidado)
    expect(cerrar).toEqual(consolidado)
    // `crearCiclo` es la excepción: usa el consolidado solo para elegir empresas (cada alta lleva la suya).
    expect(doble.escriturasHechas().every(w => w.tabla === 'rrhh_eval_ciclos' && w.op === 'insert')).toBe(true)
  })

  it.each([
    ['no_autenticado', 'Tu sesión expiró: vuelve a iniciar sesión'],
    ['sin_acceso', 'Solo RRHH administra las evaluaciones'],
    ['sin_vinculo', 'Tu usuario no está vinculado a un colaborador del padrón'],
    ['padron_excedido', 'No se pudo comprobar tu acceso, inténtalo de nuevo'],
    ['sin_empresas', 'No se pudo comprobar tu acceso, inténtalo de nuevo'],
  ])('el motivo %s del guard se traduce, sin filtrar el detalle interno', async (motivo, mensaje) => {
    m.falloGuard = new m.ErrorRrhh(motivo, 'detalle interno')
    for (const r of await todasLasAcciones()) expect(r).toEqual({ ok: false, error: mensaje })
    expect(doble.anotaciones).toEqual([])
  })

  it('un error que no es del guard se relanza, no se disfraza de falta de permiso', async () => {
    m.falloGuard = new Error('fetch failed')
    await expect(a.abrirCiclo(CICLO)).rejects.toThrow('fetch failed')
  })

  it('cada acción empieza por el guard de permiso y el archivo solo exporta acciones async', () => {
    const fuente = readFileSync('lib/rrhh/evaluaciones/ciclos-actions.ts', 'utf8')
    const cuerpos = fuente.split(/export async function /).slice(1)
    expect(cuerpos).toHaveLength(4)
    for (const c of cuerpos) expect(c).toMatch(/\{\s*\n\s*const g = await exigirAdministrador\(\)/)
    expect(fuente.match(/^export /gm)).toHaveLength(4)
  })
})
