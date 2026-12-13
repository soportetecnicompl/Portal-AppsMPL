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
  fkEnBorrado: false,
  intentosBorrado: 0,
  revalidatePath: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  // Como supabaseFalso, pero un DELETE sobre versiones puede fallar por la llave foránea (la carrera).
  return {
    getSupabase: () => ({
      ...supabaseFalso,
      from: (tabla: string) => {
        const b = supabaseFalso.from(tabla)
        if (tabla !== 'rrhh_eval_pregunta_versiones') return b
        const borrar = b.delete.bind(b)
        const then = b.then.bind(b)
        let esBorrado = false
        b.delete = () => { esBorrado = true; m.intentosBorrado++; return borrar() }
        b.then = ((ok?: (r: unknown) => unknown, ko?: (e: unknown) => unknown) =>
          esBorrado && m.fkEnBorrado
            ? Promise.resolve({ data: null, error: { message: 'violates foreign key constraint', code: '23503' } }).then(ok, ko)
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

const a = await import('./banco-actions')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'
const SEC = '11111111-1111-4111-8111-111111111111'
const SEC2 = '12121212-1212-4212-8212-121212121212'
const SEC_AJENA = '22222222-2222-4222-8222-222222222222'
const PRE = '33333333-3333-4333-8333-333333333333'
const PRE2 = '34343434-3434-4434-8434-343434343434'
const PRE3 = '35353535-3535-4535-8535-353535353535'
const PRE_AJENA = '36363636-3636-4636-8636-363636363636'
const VER = '44444444-4444-4444-8444-444444444444'
const SIN_PERMISO = { ok: false, error: 'Solo RRHH administra las evaluaciones' }

const seccion = (id: string, extra: Record<string, unknown> = {}) => (
  { id, empresa_id: EMP, nombre: 'Liderazgo', orden: 1, activo: true, ...extra }
)
const pregunta = (id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, seccion_id: SEC, orden: 1, activo: true,
  aplica_auto: true, aplica_lider: true, aplica_equipo: true, ...extra,
})
const version = (extra: Record<string, unknown> = {}) => ({
  id: VER, empresa_id: EMP, pregunta_id: PRE, version: 2, texto: 'Comunica con claridad', texto_otro: '',
  tipo: 'escala5', niveles: [], obligatoria: true, permite_sin_info: false, ...extra,
})
const ENTRADA = {
  seccionId: SEC, texto: 'Comunica con claridad', textoOtro: '', tipo: 'escala5', niveles: [],
  obligatoria: true, permiteSinInfo: false, aplicaAuto: true, aplicaLider: true, aplicaEquipo: true,
}

function cargarPregunta(opts: { enCiclo: boolean }) {
  doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
  doble.lecturas.set('rrhh_eval_preguntas', { data: [pregunta(PRE)], error: null })
  // La vigente es la 2; la 1 queda detrás.
  doble.lecturas.set('rrhh_eval_pregunta_versiones', {
    data: [version({ id: 'v1-x', version: 1, texto: 'Primera redacción' }), version()], error: null,
  })
  doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
    data: opts.enCiclo ? [{ id: 'cp-1', version_id: VER }] : [], error: null,
  })
}

function todasLasAcciones() {
  return Promise.all([
    a.guardarSeccion(null, { nombre: 'Equipo' }),
    a.activarSeccion(SEC, false),
    a.guardarPreguntaBanco(null, ENTRADA),
    a.activarPreguntaBanco(PRE, false),
    a.moverPreguntaBanco(PRE, 'arriba'),
    a.moverSeccionBanco(SEC, 'abajo'),
  ])
}

beforeEach(() => {
  doble.reiniciar()
  m.role = 'admin_rrhh'
  m.ambito = ambitoUna(EMP) as Ambito
  m.falloGuard = null
  m.fkEnBorrado = false
  m.intentosBorrado = 0
  m.revalidatePath.mockClear()
})

describe('guardarSeccion', () => {
  it('guardarSeccion rechaza a quien no administra', async () => {
    for (const role of ['analista_rrhh', 'jefatura', 'colaborador', 'auditor']) {
      m.role = role
      for (const r of await todasLasAcciones()) expect(r).toEqual(SIN_PERMISO)
    }
    expect(doble.anotaciones).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
  })

  it('guardarSeccion rechaza un nombre repetido en la misma empresa sin distinguir acentos ni mayúsculas', async () => {
    doble.lecturas.set('rrhh_eval_secciones', {
      data: [seccion(SEC, { nombre: 'Comunicación' })], error: null,
    })
    const r = await a.guardarSeccion(null, { nombre: '  COMUNICACION ' })
    expect(r).toEqual({ ok: false, error: 'Ya existe una sección con ese nombre' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('guardarSeccion crea la sección al final, en la empresa del ámbito', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC, { orden: 3 })], error: null })
    expect(await a.guardarSeccion(null, { nombre: ' Equipo ' })).toEqual({ ok: true, id: 'nuevo' })
    expect(doble.de('rrhh_eval_secciones', 'insert')[0]!.payload).toEqual({
      nombre: 'Equipo', orden: 4, empresa_id: EMP,
    })
  })

  it('guardarSeccion renombra una sección sin chocar consigo misma', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC, { nombre: 'Equipo' })], error: null })
    expect(await a.guardarSeccion(SEC, { nombre: 'EQUIPO' })).toEqual({ ok: true, id: SEC })
    expect(doble.de('rrhh_eval_secciones', 'update')[0]!.payload).toEqual({ nombre: 'EQUIPO' })
  })
})

describe('guardarPreguntaBanco', () => {
  it('guardarPreguntaBanco con id nulo crea pregunta y versión 1 con empresa_id del ámbito', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
    doble.lecturas.set('rrhh_eval_preguntas', { data: [pregunta(PRE, { orden: 2 })], error: null })
    doble.escrituras.set('rrhh_eval_preguntas', { data: [{ id: PRE2 }], error: null })
    const r = await a.guardarPreguntaBanco(null, ENTRADA)
    expect(r).toEqual({ ok: true, id: PRE2 })
    expect(doble.de('rrhh_eval_preguntas', 'insert')[0]!.payload).toEqual({
      seccion_id: SEC, orden: 3, aplica_auto: true, aplica_lider: true, aplica_equipo: true, empresa_id: EMP,
    })
    expect(doble.de('rrhh_eval_pregunta_versiones', 'insert')[0]!.payload).toEqual({
      pregunta_id: PRE2, version: 1, texto: 'Comunica con claridad', texto_otro: '', tipo: 'escala5',
      niveles: [], obligatoria: true, permite_sin_info: false, empresa_id: EMP,
    })
  })

  it('guardarPreguntaBanco sin cambios de contenido sobre una pregunta ya en un ciclo no crea versión', async () => {
    cargarPregunta({ enCiclo: true })
    expect(await a.guardarPreguntaBanco(PRE, ENTRADA)).toEqual({ ok: true, id: PRE })
    expect(doble.de('rrhh_eval_pregunta_versiones').filter(x => x.op !== 'select')).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('guardarPreguntaBanco con cambio de texto sobre una pregunta cuya versión vigente ya está en rrhh_eval_ciclo_preguntas crea versión N+1 y deja intacta la N', async () => {
    cargarPregunta({ enCiclo: true })
    const r = await a.guardarPreguntaBanco(PRE, { ...ENTRADA, texto: 'Comunica con mucha claridad' })
    expect(r).toEqual({ ok: true, id: PRE })
    const altas = doble.de('rrhh_eval_pregunta_versiones', 'insert')
    expect(altas).toHaveLength(1)
    expect(altas[0]!.payload).toMatchObject({
      pregunta_id: PRE, version: 3, texto: 'Comunica con mucha claridad', empresa_id: EMP,
    })
    expect(doble.de('rrhh_eval_pregunta_versiones', 'update')).toEqual([])
    expect(doble.de('rrhh_eval_pregunta_versiones', 'delete')).toEqual([])
  })

  it('guardarPreguntaBanco con cambio de texto sobre una versión que ningún ciclo usó inserta la N+1 primero y retira la N sin uso', async () => {
    cargarPregunta({ enCiclo: false })
    const r = await a.guardarPreguntaBanco(PRE, { ...ENTRADA, texto: 'Comunica con mucha claridad' })
    expect(r).toEqual({ ok: true, id: PRE })
    const ops = doble.escriturasHechas().filter(x => x.tabla === 'rrhh_eval_pregunta_versiones')
    expect(ops.map(x => x.op)).toEqual(['insert', 'delete'])
    expect(ops[0]!.payload).toMatchObject({ pregunta_id: PRE, version: 3, texto: 'Comunica con mucha claridad' })
    expect(ops[1]!.filtros).toContain(`eq:id=${VER}`)
    expect(doble.de('rrhh_eval_pregunta_versiones', 'update')).toEqual([])
    // La comprobación de uso ocurre DESPUÉS del alta.
    const orden = doble.peticiones.map(p => p.split(' ').slice(0, 2).join(' '))
    expect(orden.indexOf('POST rrhh_eval_pregunta_versiones')).toBeLessThan(orden.indexOf('GET rrhh_eval_ciclo_preguntas'))
  })

  it('guardarPreguntaBanco: si un ciclo copió la N justo antes de borrarla, la llave foránea la conserva y la acción sigue ok', async () => {
    cargarPregunta({ enCiclo: false })
    m.fkEnBorrado = true
    const r = await a.guardarPreguntaBanco(PRE, { ...ENTRADA, texto: 'Comunica con mucha claridad' })
    expect(r).toEqual({ ok: true, id: PRE })
    expect(doble.de('rrhh_eval_pregunta_versiones', 'insert')).toHaveLength(1)
    expect(m.intentosBorrado).toBe(1)
  })

  it('guardarPreguntaBanco: si falla la lectura de uso en ciclos, no se borra nada', async () => {
    cargarPregunta({ enCiclo: false })
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', { data: null, error: { message: 'boom' } })
    await expect(a.guardarPreguntaBanco(PRE, { ...ENTRADA, texto: 'Otro texto' })).rejects.toThrow(/boom/)
    expect(doble.de('rrhh_eval_pregunta_versiones', 'delete')).toEqual([])
  })

  it('guardarPreguntaBanco rechaza una pregunta de una sección de otra empresa', async () => {
    doble.lecturas.set('rrhh_eval_secciones', {
      data: [seccion(SEC_AJENA, { empresa_id: OTRA })], error: null,
    })
    const r = await a.guardarPreguntaBanco(null, { ...ENTRADA, seccionId: SEC_AJENA })
    expect(r).toEqual({ ok: false, error: 'Esa sección no existe' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('guardarPreguntaBanco rechaza editar una pregunta de otra empresa', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [pregunta(PRE_AJENA, { empresa_id: OTRA })], error: null,
    })
    expect(await a.guardarPreguntaBanco(PRE_AJENA, ENTRADA)).toEqual({ ok: false, error: 'Esa pregunta no existe' })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('guardarPreguntaBanco no deja pasar una entrada mal formada: niveles que no son lista de textos', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
    for (const niveles of ['uno,dos', [1, 2], { a: 1 }, null]) {
      const r = await a.guardarPreguntaBanco(null, { ...ENTRADA, tipo: 'niveles', niveles })
      expect(r.ok).toBe(false)
    }
    expect(await a.guardarPreguntaBanco(null, 'hola')).toMatchObject({ ok: false })
    expect(await a.guardarPreguntaBanco(null, { ...ENTRADA, texto: 42 })).toMatchObject({ ok: true })
    expect(await a.guardarPreguntaBanco(null, { ...ENTRADA, tipo: 'otro' })).toMatchObject({ ok: false })
    expect(await a.guardarPreguntaBanco('no-uuid', ENTRADA)).toMatchObject({ ok: false })
  })

  it('guardarPreguntaBanco de texto ignora permiteSinInfo en vez de rechazar', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
    const r = await a.guardarPreguntaBanco(null, {
      ...ENTRADA, tipo: 'texto', obligatoria: false, permiteSinInfo: true,
    })
    expect(r.ok).toBe(true)
    expect(doble.de('rrhh_eval_pregunta_versiones', 'insert')[0]!.payload).toMatchObject({
      tipo: 'texto', permite_sin_info: false, niveles: [],
    })
  })

  it('guardarPreguntaBanco: la empresa de la escritura sale del ámbito, no de la entrada', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
    await a.guardarPreguntaBanco(null, { ...ENTRADA, empresa_id: OTRA, empresaId: OTRA })
    for (const x of doble.escriturasHechas()) {
      expect((x.payload as { empresa_id?: string }).empresa_id).toBe(EMP)
    }
  })
})

describe('activar y mover', () => {
  it('activarPreguntaBanco solo cambia activo y no toca ninguna fila de ciclo', async () => {
    cargarPregunta({ enCiclo: true })
    expect(await a.activarPreguntaBanco(PRE, false)).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toHaveLength(1)
    const [w] = doble.escriturasHechas()
    expect(w).toMatchObject({ tabla: 'rrhh_eval_preguntas', op: 'update', payload: { activo: false } })
    expect(doble.de('rrhh_eval_ciclo_preguntas')).toEqual([])
    expect(doble.de('rrhh_eval_pregunta_versiones')).toEqual([])
  })

  it('activarSeccion solo cambia activo', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
    expect(await a.activarSeccion(SEC, false)).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toHaveLength(1)
    expect(doble.escriturasHechas()[0]).toMatchObject({ tabla: 'rrhh_eval_secciones', op: 'update', payload: { activo: false } })
  })

  it('activarPreguntaBanco rechaza un estado que no es booleano', async () => {
    expect(await a.activarPreguntaBanco(PRE, 'true' as unknown as boolean)).toMatchObject({ ok: false })
    expect(doble.anotaciones).toEqual([])
  })

  it('moverPreguntaBanco intercambia el orden con la vecina y no hace nada en el extremo', async () => {
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [
        pregunta(PRE, { orden: 1 }), pregunta(PRE2, { orden: 2 }), pregunta(PRE3, { orden: 3 }),
        // De otra sección: no cuenta como vecina.
        pregunta(PRE_AJENA, { orden: 2, seccion_id: SEC2 }),
      ],
      error: null,
    })
    expect(await a.moverPreguntaBanco(PRE2, 'arriba')).toEqual({ ok: true })
    const cambios = doble.de('rrhh_eval_preguntas', 'update')
    expect(cambios).toHaveLength(2)
    const porId = Object.fromEntries(cambios.map(c => [c.filtros.find(f => f.startsWith('eq:id='))!.slice(6), c.payload]))
    expect(porId).toEqual({ [PRE2]: { orden: 1 }, [PRE]: { orden: 2 } })

    doble.anotaciones = []
    expect(await a.moverPreguntaBanco(PRE, 'arriba')).toEqual({ ok: true })
    expect(await a.moverPreguntaBanco(PRE3, 'abajo')).toEqual({ ok: true })
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('moverPreguntaBanco renumera cuando dos preguntas comparten orden', async () => {
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [pregunta(PRE, { orden: 0 }), pregunta(PRE2, { orden: 0 })], error: null,
    })
    expect(await a.moverPreguntaBanco(PRE2, 'arriba')).toEqual({ ok: true })
    const porId = Object.fromEntries(doble.de('rrhh_eval_preguntas', 'update').map(c => [
      c.filtros.find(f => f.startsWith('eq:id='))!.slice(6), c.payload,
    ]))
    // Orden de lectura estable por id: PRE (3333…) antes que PRE2 (3434…); al subir PRE2 quedan invertidas.
    expect(porId).toEqual({ [PRE2]: { orden: 1 }, [PRE]: { orden: 2 } })
  })

  it('moverSeccionBanco intercambia el orden con la vecina', async () => {
    doble.lecturas.set('rrhh_eval_secciones', {
      data: [seccion(SEC, { orden: 1 }), seccion(SEC2, { orden: 2, nombre: 'Equipo' })], error: null,
    })
    expect(await a.moverSeccionBanco(SEC, 'abajo')).toEqual({ ok: true })
    const porId = Object.fromEntries(doble.de('rrhh_eval_secciones', 'update').map(c => [
      c.filtros.find(f => f.startsWith('eq:id='))!.slice(6), c.payload,
    ]))
    expect(porId).toEqual({ [SEC]: { orden: 2 }, [SEC2]: { orden: 1 } })
  })

  it('mover no acepta una dirección desconocida ni un id ajeno', async () => {
    doble.lecturas.set('rrhh_eval_preguntas', {
      data: [pregunta(PRE_AJENA, { empresa_id: OTRA })], error: null,
    })
    expect(await a.moverPreguntaBanco(PRE, 'izquierda' as unknown as 'arriba')).toMatchObject({ ok: false })
    expect(await a.moverPreguntaBanco(PRE_AJENA, 'arriba')).toEqual({ ok: false, error: 'Esa pregunta no existe' })
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('el ámbito y el guard', () => {
  it('toda acción devuelve error y no escribe cuando el ámbito es consolidado (sin empresa única)', async () => {
    m.ambito = ambitoVarias([EMP, OTRA])
    cargarPregunta({ enCiclo: false })
    for (const r of await todasLasAcciones()) {
      expect(r).toEqual({
        ok: false, error: 'Elige una empresa: en el consolidado no se edita el banco de preguntas',
      })
    }
    expect(doble.escriturasHechas()).toEqual([])
    expect(m.revalidatePath).not.toHaveBeenCalled()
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
    await expect(a.guardarSeccion(null, { nombre: 'x' })).rejects.toThrow('fetch failed')
  })

  it('cada acción empieza por el guard de permiso', () => {
    const fuente = readFileSync('lib/rrhh/evaluaciones/banco-actions.ts', 'utf8')
    const cuerpos = fuente.split(/export async function /).slice(1)
    expect(cuerpos).toHaveLength(6)
    for (const c of cuerpos) expect(c).toMatch(/\{\s*\n\s*const g = await exigirAdministrador\(\)/)
  })

  it('una escritura exitosa revalida la ruta', async () => {
    doble.lecturas.set('rrhh_eval_secciones', { data: [seccion(SEC)], error: null })
    await a.activarSeccion(SEC, true)
    expect(m.revalidatePath).toHaveBeenCalledWith('/portales/rrhh', 'layout')
  })
})
