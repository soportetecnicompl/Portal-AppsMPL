import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { doble } from '../pulse/doble-supabase'

const m = vi.hoisted(() => ({
  empresa: 'emp-mpl' as string | null,
  yo: 'yo' as string | null,
  hoy: '2026-12-11',
  revalidar: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/empresas/guard', () => ({ empresaDelSolicitante: async () => m.empresa }))
vi.mock('@/lib/rrhh/guard', () => ({
  miColaboradorId: async () => m.yo,
  requireRrhhPerms: async () => ({ email: 'yo@mpl.hn' }),
}))
vi.mock('@/lib/fechas', async () => {
  const real = await vi.importActual<typeof import('@/lib/fechas')>('@/lib/fechas')
  return { ...real, fechaEnHonduras: () => m.hoy }
})
vi.mock('next/cache', () => ({ revalidatePath: m.revalidar }))

const { guardarRespuesta, enviarEvaluacion, guardarCambios } = await import('./mis-evaluaciones-actions')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'
const CICLO = '51515151-5151-4515-8515-515151515151'
const A1 = '61616161-6161-4616-8616-616161616161'
const A2 = '62626262-6262-4626-8626-626262626262'
const AJENA = '64646464-6464-4646-8646-646464646464'
const Q1 = '71717171-7171-4717-8717-717171717171' // escala5, obligatoria
const Q2 = '72727272-7272-4727-8727-727272727272' // niveles (4), obligatoria, permite sin info
const Q3 = '73737373-7373-4737-8737-737373737373' // texto, opcional
const QAJENA = '74747474-7474-4747-8747-747474747474' // solo aplica_equipo

const ciclo = (extra: Record<string, unknown> = {}) => ({
  id: CICLO, empresa_id: EMP, nombre: 'Evaluación 2026', inicio: '2026-01-01', cierre: '2099-12-31',
  estado: 'abierto', abierto_el: '2026-01-02T00:00:00Z', cerrado_el: null, created_at: '2026-01-01T00:00:00Z', ...extra,
})
const asig = (id: string, tipo: string, evaluador_id: string, evaluado_id: string, extra: Record<string, unknown> = {}) => (
  { id, ciclo_id: CICLO, empresa_id: EMP, tipo, estado: 'pendiente', enviada_el: null, evaluador_id, evaluado_id, ...extra }
)
const cp = (id: string, version_id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, ciclo_id: CICLO, version_id, seccion_nombre: 'Liderazgo', seccion_orden: 1, orden: 1,
  aplica_auto: true, aplica_lider: true, aplica_equipo: true, ...extra,
})
const version = (id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, texto: `Texto ${id}`, texto_otro: '', tipo: 'escala5', niveles: [],
  obligatoria: true, permite_sin_info: false, ...extra,
})
const resp = (asignacion_id: string, ciclo_pregunta_id: string, extra: Record<string, unknown> = {}) => (
  { asignacion_id, empresa_id: EMP, ciclo_pregunta_id, valor: 3, sin_info: false, comentario: '', ...extra }
)

function escenario(opts: { ciclo?: Record<string, unknown>; a1?: Record<string, unknown>; respuestas?: unknown[] } = {}) {
  doble.lecturas.set('rrhh_eval_ciclos', { data: [ciclo(opts.ciclo)], error: null })
  doble.lecturas.set('rrhh_eval_asignaciones', {
    data: [asig(A1, 'auto', 'yo', 'yo', opts.a1), asig(A2, 'lider', 'yo', 'jefe')], error: null,
  })
  doble.lecturas.set('employees', {
    data: [
      { id: 'yo', first_name: 'Yo', last_name: 'Pérez', puesto_id: null, empresa_id: EMP },
      { id: 'jefe', first_name: 'Jefa', last_name: 'Pérez', puesto_id: null, empresa_id: EMP },
    ],
    error: null,
  })
  doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
    data: [
      cp(Q1, 'v1'), cp(Q2, 'v2', { orden: 2 }), cp(Q3, 'v3', { orden: 3 }),
      cp(QAJENA, 'v1', { orden: 4, aplica_auto: false, aplica_lider: false }),
    ],
    error: null,
  })
  doble.lecturas.set('rrhh_eval_pregunta_versiones', {
    data: [
      version('v1'),
      version('v2', { tipo: 'niveles', niveles: ['a', 'b', 'c', 'd'], permite_sin_info: true }),
      version('v3', { tipo: 'texto', obligatoria: false }),
    ],
    error: null,
  })
  doble.lecturas.set('rrhh_eval_respuestas', { data: opts.respuestas ?? [], error: null })
}

const escrituras = () => doble.escriturasHechas()
const lecturasDeRespuestas = () => doble.de('rrhh_eval_respuestas', 'select')
/** El guard de una `auto` lee además si su evaluación hacia abajo está firmada: esa lectura va en la cola. */
const SIN_FIRMA = { data: [], error: null }

beforeEach(() => {
  doble.reiniciar()
  m.empresa = EMP
  m.yo = 'yo'
  m.hoy = '2026-12-11'
  m.revalidar.mockReset()
})

describe('guardarRespuesta', () => {
  it('guardarRespuesta rechaza una asignación ajena sin escribir y sin leer respuestas', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', { data: [asig(AJENA, 'equipo', 'otro', 'yo')], error: null })
    const r = await guardarRespuesta(AJENA, { preguntaId: Q1, valor: 3 })
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
    expect(lecturasDeRespuestas()).toEqual([])
  })

  it('guardarRespuesta rechaza una asignación de otra empresa', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', { data: [asig(A1, 'auto', 'yo', 'yo', { empresa_id: OTRA })], error: null })
    const r = await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
    expect(lecturasDeRespuestas()).toEqual([])
  })

  it('guardarRespuesta rechaza con el ciclo cerrado y con el día de cierre ya pasado (con hoy de fechaEnHonduras)', async () => {
    escenario({ ciclo: { estado: 'cerrado' } })
    const cerrado = await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })
    expect(cerrado.ok).toBe(false)

    doble.reiniciar()
    escenario({ ciclo: { cierre: '2026-12-10' } })
    m.hoy = '2026-12-11'
    const vencido = await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })
    expect(vencido.ok).toBe(false)
    expect(escrituras()).toEqual([])

    // El mismo día del cierre todavía se puede.
    m.hoy = '2026-12-10'
    expect((await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })).ok).toBe(true)
  })

  it('guardarRespuesta rechaza una pregunta que no es del cuestionario de esa asignación (otro tipo o de otro ciclo)', async () => {
    escenario()
    const otroTipo = await guardarRespuesta(A1, { preguntaId: QAJENA, valor: 3 })
    const otroCiclo = await guardarRespuesta(A1, { preguntaId: '75757575-7575-4757-8757-757575757575', valor: 3 })
    const sinId = await guardarRespuesta(A1, { valor: 3 })
    const basura = await guardarRespuesta(A1, null)
    for (const r of [otroTipo, otroCiclo, sinId, basura]) expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
  })

  it('guardarRespuesta rechaza valor fuera del rango de la copia congelada, sinInfo no permitido y comentario de más de 2000 caracteres', async () => {
    escenario()
    for (const entrada of [
      { preguntaId: Q1, valor: 6 },
      { preguntaId: Q1, valor: 0 },
      { preguntaId: Q1, valor: 2.5 },
      { preguntaId: Q2, valor: 5 }, // la copia congelada tiene 4 niveles
      { preguntaId: Q1, sinInfo: true }, // Q1 no permite sin información
      { preguntaId: Q3, sinInfo: true }, // texto nunca
      { preguntaId: Q3, comentario: 'x'.repeat(2001) },
    ]) {
      expect((await guardarRespuesta(A1, entrada)).ok, JSON.stringify(entrada).slice(0, 60)).toBe(false)
    }
    expect(escrituras()).toEqual([])
  })

  it('guardarRespuesta hace upsert con onConflict por (asignacion_id, ciclo_pregunta_id), con la empresa_id de la persona, y pasa la asignación de pendiente a en_curso solo en el primer guardado', async () => {
    escenario()
    const r = await guardarRespuesta(A1, { preguntaId: Q1, valor: 4 })
    expect(r).toEqual({ ok: true, respondidas: 1, total: 2 })

    const up = doble.de('rrhh_eval_respuestas', 'upsert')
    expect(up).toHaveLength(1)
    expect(up[0]!.filtros).toContain('onConflict:asignacion_id,ciclo_pregunta_id')
    const filas = up[0]!.payload as Record<string, unknown>[]
    expect(filas).toHaveLength(1)
    expect(filas[0]).toMatchObject({ asignacion_id: A1, ciclo_pregunta_id: Q1, valor: 4, sin_info: false, comentario: '', empresa_id: EMP })

    const estado = doble.de('rrhh_eval_asignaciones', 'update')
    expect(estado).toHaveLength(1)
    expect(estado[0]!.payload).toEqual({ estado: 'en_curso' })
    expect(estado[0]!.filtros).toContain('eq:estado=pendiente')
    expect(estado[0]!.filtros).toContain(`eq:id=${A1}`)

    // Ya en curso: guarda, pero no vuelve a tocar el estado.
    doble.reiniciar()
    escenario({ a1: { estado: 'en_curso' }, respuestas: [resp(A1, Q1)] })
    expect((await guardarRespuesta(A1, { preguntaId: Q2, valor: 2 })).ok).toBe(true)
    expect(doble.de('rrhh_eval_respuestas', 'upsert')).toHaveLength(1)
    expect(doble.de('rrhh_eval_asignaciones', 'update')).toEqual([])
    expect(m.revalidar).toHaveBeenCalled()
  })

  it('guardarRespuesta guarda sin información y un comentario, y no escribe un comentario vacío que no existía', async () => {
    escenario({ a1: { estado: 'en_curso' } })
    expect((await guardarRespuesta(A1, { preguntaId: Q2, sinInfo: true })).ok).toBe(true)
    const fila = (doble.de('rrhh_eval_respuestas', 'upsert')[0]!.payload as Record<string, unknown>[])[0]
    expect(fila).toMatchObject({ valor: null, sin_info: true, comentario: '' })

    doble.reiniciar()
    escenario({ a1: { estado: 'en_curso' } })
    expect((await guardarRespuesta(A1, { preguntaId: Q3, comentario: '   ' })).ok).toBe(true)
    expect(escrituras()).toEqual([])

    // Si ya había un comentario, vaciarlo SÍ se guarda (si no, el viejo quedaría).
    doble.reiniciar()
    escenario({ a1: { estado: 'en_curso' }, respuestas: [resp(A1, Q3, { valor: null, comentario: 'hola' })] })
    expect((await guardarRespuesta(A1, { preguntaId: Q3, comentario: '' })).ok).toBe(true)
    expect((doble.de('rrhh_eval_respuestas', 'upsert')[0]!.payload as Record<string, unknown>[])[0]).toMatchObject({ comentario: '' })
  })

  it('guardarRespuesta rechaza si la asignación ya está enviada', async () => {
    escenario({ a1: { estado: 'enviada', enviada_el: '2026-12-01T00:00:00Z' } })
    const r = await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
  })
})

describe('guardarRespuesta frente a un envío concurrente', () => {
  it('no borra ni restaura nada después del upsert aunque la asignación pase a enviada justo después', async () => {
    escenario({ respuestas: [resp(A1, Q3, { valor: null, comentario: 'hola' })] })
    doble.colas.set('rrhh_eval_asignaciones', [
      { data: [asig(A1, 'auto', 'yo', 'yo', { estado: 'en_curso' })], error: null },
      SIN_FIRMA,
      { data: [asig(A1, 'auto', 'yo', 'yo', { estado: 'enviada', enviada_el: '2026-12-11T10:00:00Z' })], error: null },
    ])
    const r = await guardarRespuesta(A1, { preguntaId: Q3, comentario: '' })
    expect(r.ok).toBe(true)
    expect(doble.de('rrhh_eval_respuestas', 'upsert')).toHaveLength(1)
    expect(doble.de('rrhh_eval_respuestas', 'delete')).toEqual([])
    expect(doble.de('rrhh_eval_asignaciones').filter(a => a.op !== 'select')).toEqual([])
  })
})

describe('enviarEvaluacion', () => {
  it('enviarEvaluacion rechaza con obligatorias faltantes y dice cuántas', async () => {
    escenario({ a1: { estado: 'en_curso' }, respuestas: [resp(A1, Q1)] })
    const r = await enviarEvaluacion(A1)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/1/)
    expect(escrituras()).toEqual([])

    doble.reiniciar()
    escenario()
    const dos = await enviarEvaluacion(A1)
    expect((dos as { error: string }).error).toMatch(/2/)
  })

  it('enviarEvaluacion marca enviada con enviada_el y condición de estado previo; la segunda llamada seguida devuelve un error claro y no duplica', async () => {
    escenario({ a1: { estado: 'en_curso' }, respuestas: [resp(A1, Q1), resp(A1, Q2, { valor: null, sin_info: true })] })
    const r = await enviarEvaluacion(A1)
    expect(r).toEqual({ ok: true, pendientes: 1 }) // A2 sigue sin enviar
    const up = doble.de('rrhh_eval_asignaciones', 'update')
    expect(up).toHaveLength(1)
    expect(up[0]!.payload).toMatchObject({ estado: 'enviada', enviada_el: expect.any(String) })
    expect(up[0]!.filtros).toContain('eq:estado=en_curso')
    expect(up[0]!.filtros).toContain(`eq:id=${A1}`)

    // Segunda llamada: la lectura ya la ve enviada.
    doble.reiniciar()
    escenario({ a1: { estado: 'enviada', enviada_el: '2026-12-11T10:00:00Z' }, respuestas: [resp(A1, Q1), resp(A1, Q2)] })
    const otra = await enviarEvaluacion(A1)
    expect(otra.ok).toBe(false)
    expect((otra as { error: string }).error).toMatch(/ya (se )?envi/i)
    expect(escrituras()).toEqual([])

    // Doble clic en carrera: la lectura del guard la ve en curso, el UPDATE condicionado no toca filas y
    // la relectura confirma que ya está enviada.
    doble.reiniciar()
    escenario({ a1: { estado: 'en_curso' }, respuestas: [resp(A1, Q1), resp(A1, Q2)] })
    doble.colas.set('rrhh_eval_asignaciones', [
      { data: [asig(A1, 'auto', 'yo', 'yo', { estado: 'en_curso' })], error: null },
      SIN_FIRMA,
      { data: [asig(A1, 'auto', 'yo', 'yo', { estado: 'enviada', enviada_el: '2026-12-11T10:00:00Z' })], error: null },
    ])
    doble.escrituras.set('rrhh_eval_asignaciones', { data: [], error: null })
    const carrera = await enviarEvaluacion(A1)
    expect(carrera.ok).toBe(false)
    expect((carrera as { error: string }).error).toMatch(/ya (se )?envi/i)
  })

  it('enviarEvaluacion con cero filas relee: si NO está enviada reintenta una vez con el estado actual y no dice que ya se envió', async () => {
    escenario({ a1: { estado: 'pendiente' }, respuestas: [resp(A1, Q1), resp(A1, Q2)] })
    doble.colas.set('rrhh_eval_asignaciones', [
      { data: [asig(A1, 'auto', 'yo', 'yo', { estado: 'pendiente' })], error: null },
      SIN_FIRMA,
      { data: [asig(A1, 'auto', 'yo', 'yo', { estado: 'en_curso' })], error: null },
    ])
    doble.escrituras.set('rrhh_eval_asignaciones', { data: [], error: null })
    const r = await enviarEvaluacion(A1)
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).not.toMatch(/ya (se )?envi/i)
    const ups = doble.de('rrhh_eval_asignaciones', 'update')
    expect(ups).toHaveLength(2)
    expect(ups[0]!.filtros).toContain('eq:estado=pendiente')
    expect(ups[1]!.filtros).toContain('eq:estado=en_curso')
  })

  it('enviarEvaluacion rechaza ajena, de otra empresa y con ciclo cerrado', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', { data: [asig(AJENA, 'equipo', 'otro', 'yo')], error: null })
    expect((await enviarEvaluacion(AJENA)).ok).toBe(false)

    doble.reiniciar()
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', { data: [asig(A1, 'auto', 'yo', 'yo', { empresa_id: OTRA })], error: null })
    expect((await enviarEvaluacion(A1)).ok).toBe(false)

    doble.reiniciar()
    escenario({ ciclo: { estado: 'cerrado' }, respuestas: [resp(A1, Q1), resp(A1, Q2)] })
    expect((await enviarEvaluacion(A1)).ok).toBe(false)
    expect(escrituras()).toEqual([])
  })
})

describe('guardarCambios', () => {
  const ENVIADA = { estado: 'enviada', enviada_el: '2026-12-01T10:00:00Z' }
  const completa = [{ preguntaId: Q1, valor: 5 }, { preguntaId: Q2, sinInfo: true }, { preguntaId: Q3, comentario: 'nuevo' }]

  it('guardarCambios rechaza una asignación no enviada y una lista con una obligatoria sin responder, sin escribir nada', async () => {
    escenario({ a1: { estado: 'en_curso' } })
    expect((await guardarCambios(A1, completa)).ok).toBe(false)
    expect(escrituras()).toEqual([])

    doble.reiniciar()
    escenario({ a1: ENVIADA, respuestas: [resp(A1, Q1), resp(A1, Q2)] })
    const r = await guardarCambios(A1, [{ preguntaId: Q1, valor: 5 }, { preguntaId: Q3, comentario: 'x' }])
    expect(r.ok).toBe(false)
    expect(escrituras()).toEqual([])
    // Tampoco con una lista que no es lista.
    expect((await guardarCambios(A1, { preguntaId: Q1 })).ok).toBe(false)
    expect((await guardarCambios(A1, null)).ok).toBe(false)
    expect(escrituras()).toEqual([])
  })

  it('guardarCambios valida toda la lista antes de la primera escritura (un valor inválido en la última no deja nada escrito) y hace un solo upsert y un solo borrado acotado por asignacion_id', async () => {
    escenario({ a1: ENVIADA, respuestas: [resp(A1, Q1), resp(A1, Q2), resp(A1, Q3, { valor: null, comentario: 'viejo' })] })
    const invalida = await guardarCambios(A1, [{ preguntaId: Q1, valor: 5 }, { preguntaId: Q2, valor: 1 }, { preguntaId: Q3, comentario: 'x'.repeat(2001) }])
    expect(invalida.ok).toBe(false)
    expect(escrituras()).toEqual([])

    // Q3 (comentario) ya no viene: se borra; Q1 y Q2 se reemplazan.
    const r = await guardarCambios(A1, [{ preguntaId: Q1, valor: 5 }, { preguntaId: Q2, sinInfo: true }, { preguntaId: Q3, comentario: '  ' }])
    expect(r.ok).toBe(true)
    const ups = doble.de('rrhh_eval_respuestas', 'upsert')
    const dels = doble.de('rrhh_eval_respuestas', 'delete')
    expect(ups).toHaveLength(1)
    expect(dels).toHaveLength(1)
    expect(ups[0]!.filtros).toContain('onConflict:asignacion_id,ciclo_pregunta_id')
    const filas = ups[0]!.payload as Record<string, unknown>[]
    expect(filas.map(f => f.ciclo_pregunta_id)).toEqual([Q1, Q2])
    expect(filas[1]).toMatchObject({ valor: null, sin_info: true })
    expect(filas.every(f => f.asignacion_id === A1 && f.empresa_id === EMP)).toBe(true)
    expect(dels[0]!.filtros).toContain(`eq:asignacion_id=${A1}`)
    expect(dels[0]!.filtros).toContain(`not:ciclo_pregunta_id.in=(${Q1},${Q2})`)
    // El upsert sale antes que el borrado.
    const orden = doble.peticiones.filter(p => p.includes('rrhh_eval_respuestas') && !p.startsWith('GET'))
    expect(orden[0]!.startsWith('POST')).toBe(true)
    expect(orden[1]!.startsWith('DELETE')).toBe(true)
  })

  it('guardarCambios conserva estado y enviada_el', async () => {
    escenario({ a1: ENVIADA, respuestas: [resp(A1, Q1), resp(A1, Q2)] })
    expect((await guardarCambios(A1, completa)).ok).toBe(true)
    expect(doble.de('rrhh_eval_asignaciones', 'update')).toEqual([])
    expect(doble.de('rrhh_eval_asignaciones').filter(a => a.op !== 'select')).toEqual([])
  })

  it('guardarCambios rechaza con el ciclo cerrado, una pregunta de otro cuestionario y repetidas', async () => {
    escenario({ a1: ENVIADA, ciclo: { estado: 'cerrado' } })
    expect((await guardarCambios(A1, completa)).ok).toBe(false)
    doble.reiniciar()
    escenario({ a1: ENVIADA })
    expect((await guardarCambios(A1, [...completa, { preguntaId: QAJENA, valor: 3 }])).ok).toBe(false)
    expect((await guardarCambios(A1, [...completa, { preguntaId: Q1, valor: 2 }])).ok).toBe(false)
    expect(escrituras()).toEqual([])
  })
})

describe('transversales', () => {
  it('ninguna acción acepta empresa ni evaluador en el payload: un payload con empresa_id/evaluador_id escribe igual con la empresa y la persona de la sesión', async () => {
    escenario()
    const intruso = { empresa_id: OTRA, evaluador_id: 'otro', asignacion_id: AJENA }
    expect((await guardarRespuesta(A1, { preguntaId: Q1, valor: 3, ...intruso })).ok).toBe(true)
    const fila = (doble.de('rrhh_eval_respuestas', 'upsert')[0]!.payload as Record<string, unknown>[])[0]!
    expect(fila.empresa_id).toBe(EMP)
    expect(fila.asignacion_id).toBe(A1)
    expect(fila).not.toHaveProperty('evaluador_id')
    expect(doble.de('rrhh_eval_asignaciones', 'select')[0]!.filtros).toContain('eq:evaluador_id=yo')

    doble.reiniciar()
    escenario({ a1: { estado: 'enviada', enviada_el: '2026-12-01T00:00:00Z' } })
    expect((await guardarCambios(A1, [
      { preguntaId: Q1, valor: 5, ...intruso }, { preguntaId: Q2, valor: 2, ...intruso },
    ])).ok).toBe(true)
    const filas = doble.de('rrhh_eval_respuestas', 'upsert')[0]!.payload as Record<string, unknown>[]
    expect(filas.every(f => f.empresa_id === EMP && f.asignacion_id === A1 && !('evaluador_id' in f))).toBe(true)
  })

  it('toda acción rechaza a quien no está en el padrón', async () => {
    escenario()
    for (const quien of ['yo', 'empresa'] as const) {
      doble.reiniciar()
      escenario()
      m.yo = quien === 'yo' ? null : 'yo'
      m.empresa = quien === 'empresa' ? null : EMP
      expect((await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })).ok).toBe(false)
      expect((await enviarEvaluacion(A1)).ok).toBe(false)
      expect((await guardarCambios(A1, [{ preguntaId: Q1, valor: 3 }])).ok).toBe(false)
      expect(escrituras()).toEqual([])
      expect(lecturasDeRespuestas()).toEqual([])
    }
  })

  it('un id de asignación que no es uuid se rechaza sin tocar la base', async () => {
    expect((await guardarRespuesta('no-uuid', { preguntaId: Q1, valor: 3 })).ok).toBe(false)
    expect((await enviarEvaluacion(undefined as never)).ok).toBe(false)
    expect((await guardarCambios(42 as never, [])).ok).toBe(false)
    expect(doble.anotaciones).toEqual([])
  })
})

describe('código fuente', () => {
  const fuente = readFileSync(new URL('./mis-evaluaciones-actions.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const codigo = (t: string) => t.split('\n').filter(l => {
    const x = l.trimStart()
    return !x.startsWith('*') && !x.startsWith('//') && !x.startsWith('/*')
  }).join('\n')

  it('las tres acciones llaman al guard de titularidad antes de cualquier escritura, y el archivo exporta solo funciones async', () => {
    expect(fuente.startsWith(`'use server'`)).toBe(true)
    const exportados = [...fuente.matchAll(/^export\s+(.*)$/gm)].map(x => x[1]!)
    expect(exportados.length).toBe(3)
    for (const e of exportados) expect(e).toMatch(/^async function /)
    expect([...fuente.matchAll(/^export async function (\w+)/gm)].map(x => x[1])).toEqual(['guardarRespuesta', 'enviarEvaluacion', 'guardarCambios'])

    for (const nombre of ['guardarRespuesta', 'enviarEvaluacion', 'guardarCambios']) {
      const i = fuente.indexOf(`export async function ${nombre}`)
      const j = fuente.indexOf('\nexport async function ', i + 1)
      const c = codigo(fuente.slice(i, j === -1 ? undefined : j))
      const guard = c.indexOf('await exigirMiAsignacion(')
      expect(guard, `${nombre} no llama al guard`).toBeGreaterThan(-1)
      for (const escritura of ['.upsert', '.update', '.insert', '.escribir(', '.borrarDonde(', '.upsertarDeDerivacion(']) {
        const pos = c.indexOf(escritura)
        if (pos !== -1) expect(guard, `${nombre}: ${escritura} antes del guard`).toBeLessThan(pos)
      }
      // La empresa y la persona salen de la sesión, nunca del payload.
      expect(c).not.toMatch(/entrada\??\.(empresa|evaluador)/i)
    }
  })

  it('ninguna lectura de este archivo toca respuestas ni asignaciones fuera del guard', () => {
    expect(codigo(fuente)).not.toMatch(/\.tabla\(\s*['"]rrhh_eval_(respuestas|asignaciones)/)
    expect(fuente).not.toMatch(/getSupabase|\.from\(/)
  })
})

describe('bloqueo al firmar', () => {
  const A3 = '63636363-6363-4636-8636-636363636363' // `yo` evalúa a `colab` (hacia abajo)
  const REC = '65656565-6565-4656-8656-656565656565' // `jefe` evalúa a `yo` (la que `yo` firma)
  const FIRMADA_EL = { firmada_el: '2026-12-05T10:00:00Z' }
  const ENVIADA = { estado: 'enviada', enviada_el: '2026-12-01T10:00:00Z' }
  const completaEquipo = [{ preguntaId: Q1, valor: 5 }, { preguntaId: Q2, valor: 2 }, { preguntaId: QAJENA, valor: 4 }]
  const completaAuto = [{ preguntaId: Q1, valor: 5 }, { preguntaId: Q2, valor: 2 }]

  function conEquipo(opts: { a1?: Record<string, unknown>; a3?: Record<string, unknown>; rec?: Record<string, unknown>; respuestas?: unknown[] } = {}) {
    escenario({ respuestas: opts.respuestas })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asig(A1, 'auto', 'yo', 'yo', opts.a1),
        asig(A2, 'lider', 'yo', 'jefe'),
        asig(A3, 'equipo', 'yo', 'colab', { comentario_jefatura: '', plan_accion: '', firmada_el: null, ...opts.a3 }),
        asig(REC, 'equipo', 'jefe', 'yo', { ...ENVIADA, firmada_el: null, ...opts.rec }),
      ],
      error: null,
    })
  }
  const FIRMADA_MSG = 'Esta evaluación ya se firmó y no se puede cambiar'

  it('tras firmar, guardarRespuesta/enviarEvaluacion/guardarCambios sobre la equipo firmada devuelven el mensaje FIRMADA', async () => {
    conEquipo({ a3: { ...ENVIADA, ...FIRMADA_EL } })
    expect(await guardarRespuesta(A3, { preguntaId: Q1, valor: 3 })).toEqual({ ok: false, error: FIRMADA_MSG })
    expect(await enviarEvaluacion(A3)).toEqual({ ok: false, error: FIRMADA_MSG })
    expect(await guardarCambios(A3, completaEquipo)).toEqual({ ok: false, error: FIRMADA_MSG })
    expect(await guardarCambios(A3, { respuestas: completaEquipo, notas: { comentario: 'x' } })).toEqual({ ok: false, error: FIRMADA_MSG })
    expect(escrituras()).toEqual([])
  })

  it('lo mismo sobre la auto de la persona cuando su evaluación hacia abajo está firmada; sobre una lider de la misma persona siguen permitidos', async () => {
    conEquipo({ a1: { estado: 'en_curso' }, rec: FIRMADA_EL })
    expect(await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })).toEqual({ ok: false, error: FIRMADA_MSG })
    expect(await enviarEvaluacion(A1)).toEqual({ ok: false, error: FIRMADA_MSG })
    doble.reiniciar()
    conEquipo({ a1: ENVIADA, rec: FIRMADA_EL })
    expect(await guardarCambios(A1, completaAuto)).toEqual({ ok: false, error: FIRMADA_MSG })
    expect(escrituras()).toEqual([])

    // La lider de la misma persona no se bloquea por firmar.
    expect((await guardarRespuesta(A2, { preguntaId: Q1, valor: 3 })).ok).toBe(true)
    // La lectura de la firma de la auto es solo de `equipo` con `evaluado_id` = la persona, en el ciclo.
    const lecturaFirma = doble.de('rrhh_eval_asignaciones', 'select').find(a => a.filtros.includes('eq:tipo=equipo'))!
    expect(lecturaFirma.filtros).toEqual(expect.arrayContaining(['eq:evaluado_id=yo', `eq:ciclo_id=${CICLO}`]))
  })

  it('la auto no se bloquea si su evaluación hacia abajo está enviada sin firmar, ni por una firmada de otro ciclo', async () => {
    conEquipo({ a1: { estado: 'en_curso' } })
    expect((await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })).ok).toBe(true)
    doble.reiniciar()
    conEquipo({ a1: { estado: 'en_curso' }, rec: { ...FIRMADA_EL, ciclo_id: '59595959-5959-4595-8595-595959595959' } })
    expect((await guardarRespuesta(A1, { preguntaId: Q1, valor: 3 })).ok).toBe(true)
  })

  it('guardarCambios de una equipo enviada: valida respuestas Y notas antes de escribir (notas inválidas → nada escrito) y las guarda junto con las respuestas; con la evaluación firmada se rechaza', async () => {
    conEquipo({ a3: ENVIADA, respuestas: [resp(A3, Q1), resp(A3, Q2), resp(A3, QAJENA)] })
    for (const notas of [{ comentario: 'x'.repeat(2001) }, { plan: 3 }, 'suelto', [1]]) {
      const r = await guardarCambios(A3, { respuestas: completaEquipo, notas })
      expect(r.ok, JSON.stringify(notas).slice(0, 30)).toBe(false)
    }
    // Respuestas inválidas con notas válidas: tampoco nada.
    expect((await guardarCambios(A3, { respuestas: [{ preguntaId: Q1, valor: 9 }], notas: { comentario: 'ok' } })).ok).toBe(false)
    expect((await guardarCambios(A3, { notas: { comentario: 'ok' } })).ok).toBe(false)
    expect(escrituras()).toEqual([])

    const r = await guardarCambios(A3, { respuestas: completaEquipo, notas: { comentario: '  Bien  ', plan: ' Delegar ' } })
    expect(r).toEqual({ ok: true })
    const orden = doble.peticiones.filter(p => !p.startsWith('GET') && !p.startsWith('HEAD'))
    expect(orden).toHaveLength(3)
    expect(orden[0]!).toMatch(/^POST\s.*rrhh_eval_respuestas/)
    expect(orden[1]!).toMatch(/^DELETE\s.*rrhh_eval_respuestas/)
    expect(orden[2]!).toMatch(/^PATCH\s.*rrhh_eval_asignaciones/)
    const notas = doble.de('rrhh_eval_asignaciones', 'update')
    expect(notas).toHaveLength(1)
    expect(notas[0]!.payload).toEqual({ comentario_jefatura: 'Bien', plan_accion: 'Delegar' })
    expect(notas[0]!.filtros).toContain(`eq:id=${A3}`)
    expect(notas[0]!.filtros).toContain('is:firmada_el=null')

    // Sin notas (la lista de siempre) no toca la asignación.
    doble.reiniciar()
    conEquipo({ a3: ENVIADA })
    expect((await guardarCambios(A3, completaEquipo)).ok).toBe(true)
    expect(doble.de('rrhh_eval_asignaciones', 'update')).toEqual([])

    // Notas en una auto: no aplican.
    doble.reiniciar()
    conEquipo({ a1: ENVIADA })
    expect((await guardarCambios(A1, { respuestas: completaAuto, notas: { comentario: 'x' } })).ok).toBe(false)
    expect(escrituras()).toEqual([])

    // Firmada: rechazada.
    doble.reiniciar()
    conEquipo({ a3: { ...ENVIADA, ...FIRMADA_EL } })
    expect((await guardarCambios(A3, { respuestas: completaEquipo, notas: { comentario: 'x' } })).ok).toBe(false)
    expect(escrituras()).toEqual([])
  })

  it('guardarCambios con cero filas al guardar las notas (se firmó en medio) lo dice sin perder las respuestas', async () => {
    conEquipo({ a3: ENVIADA })
    doble.escrituras.set('rrhh_eval_asignaciones', { data: [], error: null })
    const r = await guardarCambios(A3, { respuestas: completaEquipo, notas: { comentario: 'x' } })
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/respuestas/i)
    expect((r as { error: string }).error).toMatch(/firm/i)
  })
})
