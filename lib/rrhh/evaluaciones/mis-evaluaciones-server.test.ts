import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { doble } from '../pulse/doble-supabase'
import { validarRespuesta } from './respuestas'

const m = vi.hoisted(() => ({
  empresa: 'emp-mpl' as string | null,
  yo: 'yo' as string | null,
  sincronizar: vi.fn(),
}))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/empresas/guard', () => ({ empresaDelSolicitante: async () => m.empresa }))
vi.mock('@/lib/rrhh/guard', () => ({ miColaboradorId: async () => m.yo }))
vi.mock('./ciclos-server', async () => {
  const real = await vi.importActual<typeof import('./ciclos-server')>('./ciclos-server')
  return { ...real, sincronizarCiclo: m.sincronizar }
})

const { getMisEvaluaciones, getCuestionario, cargarAsignacionPropia } = await import('./mis-evaluaciones-server')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'
const CICLO = '51515151-5151-4515-8515-515151515151'
const A1 = '61616161-6161-4616-8616-616161616161'
const A2 = '62626262-6262-4626-8626-626262626262'
const A3 = '63636363-6363-4636-8636-636363636363'
const AJENA = '64646464-6464-4646-8646-646464646464'

const ciclo = (extra: Record<string, unknown> = {}) => ({
  id: CICLO, empresa_id: EMP, nombre: 'Evaluación 2026', inicio: '2026-01-01', cierre: '2099-12-31',
  estado: 'abierto', abierto_el: '2026-01-02T00:00:00Z', cerrado_el: null, created_at: '2026-01-01T00:00:00Z', ...extra,
})
const asig = (id: string, tipo: string, evaluador_id: string, evaluado_id: string, extra: Record<string, unknown> = {}) => (
  { id, ciclo_id: CICLO, empresa_id: EMP, tipo, estado: 'pendiente', enviada_el: null, evaluador_id, evaluado_id, ...extra }
)
const persona = (id: string, first_name: string, extra: Record<string, unknown> = {}) => (
  { id, first_name, last_name: 'Pérez', puesto_id: 'pu1', empresa_id: EMP, ...extra }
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

function escenario(opts: { ciclo?: Record<string, unknown> } = {}) {
  doble.lecturas.set('rrhh_eval_ciclos', { data: [ciclo(opts.ciclo)], error: null })
  doble.lecturas.set('rrhh_eval_asignaciones', {
    data: [asig(A1, 'auto', 'yo', 'yo'), asig(A2, 'lider', 'yo', 'jefe'), asig(A3, 'equipo', 'yo', 'sub')],
    error: null,
  })
  doble.lecturas.set('employees', {
    data: [persona('yo', 'Yo'), persona('jefe', 'Jefa'), persona('sub', 'Sub')], error: null,
  })
  doble.lecturas.set('rrhh_puestos', { data: [{ id: 'pu1', empresa_id: EMP, nombre: 'Analista' }], error: null })
  doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
    data: [cp('q1', 'v1'), cp('q2', 'v2', { orden: 2 })], error: null,
  })
  doble.lecturas.set('rrhh_eval_pregunta_versiones', {
    data: [version('v1'), version('v2', { obligatoria: false })], error: null,
  })
  doble.lecturas.set('rrhh_eval_respuestas', { data: [], error: null })
}

beforeEach(() => {
  doble.reiniciar()
  m.empresa = EMP
  m.yo = 'yo'
  m.sincronizar.mockReset()
  m.sincronizar.mockResolvedValue({ nuevas: 0 })
})

describe('getMisEvaluaciones', () => {
  it('getMisEvaluaciones devuelve solo asignaciones donde la persona es el evaluador, con el conteo de respondidas sobre las obligatorias', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_respuestas', {
      data: [resp(A1, 'q1'), resp(A1, 'q2'), resp(A3, 'q1', { valor: null, sin_info: true })], error: null,
    })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.yo).toEqual({ id: 'yo', nombre: 'Yo Pérez' })
    expect(r.ciclo).toEqual({ id: CICLO, nombre: 'Evaluación 2026', cierre: '2099-12-31', abierto: true })
    expect(r.asignaciones.map(a => a.id)).toEqual([A1, A2, A3])
    // Solo q1 es obligatoria: q2 no cuenta ni en el total ni en lo respondido.
    expect(r.asignaciones[0]).toEqual({
      id: A1, tipo: 'auto', estado: 'pendiente', enviadaEl: null,
      evaluado: { id: 'yo', nombre: 'Yo Pérez', puesto: 'Analista' }, total: 1, respondidas: 1,
    })
    expect(r.asignaciones[1]!.respondidas).toBe(0)
    expect(r.asignaciones[2]!.respondidas).toBe(1)
    expect(r.asignaciones[2]!.evaluado.nombre).toBe('Sub Pérez')
    // Lo pide a la base acotado por evaluador.
    expect(doble.de('rrhh_eval_asignaciones', 'select')[0]!.filtros).toContain('eq:evaluador_id=yo')
  })

  it('getMisEvaluaciones no incluye asignaciones de otra persona ni de otra empresa aunque el doble las devuelva', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asig(A1, 'auto', 'yo', 'yo'),
        asig(AJENA, 'equipo', 'otro', 'yo'),
        asig('65656565-6565-4656-8656-656565656565', 'auto', 'yo', 'yo', { empresa_id: OTRA }),
      ],
      error: null,
    })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.asignaciones.map(a => a.id)).toEqual([A1])
  })

  it('getMisEvaluaciones sincroniza solo si el ciclo está abierto, y sigue mostrando lo existente si la sincronización lanza', async () => {
    escenario({ ciclo: { estado: 'cerrado' } })
    await getMisEvaluaciones('yo@mpl.hn')
    expect(m.sincronizar).not.toHaveBeenCalled()

    doble.reiniciar()
    escenario({ ciclo: { estado: 'abierto', cierre: '2000-01-01' } })
    await getMisEvaluaciones('yo@mpl.hn')
    expect(m.sincronizar).not.toHaveBeenCalled()

    doble.reiniciar()
    escenario()
    await getMisEvaluaciones('yo@mpl.hn')
    expect(m.sincronizar).toHaveBeenCalledTimes(1)
    expect(m.sincronizar.mock.calls[0]![1]).toBe(CICLO)

    m.sincronizar.mockRejectedValue(new Error('caída'))
    const silencio = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await getMisEvaluaciones('yo@mpl.hn')
    silencio.mockRestore()
    expect(r.asignaciones).toHaveLength(3)
  })

  it('getMisEvaluaciones devuelve ciclo: null y lista vacía si no hay ciclo, y no lanza si el correo no está en el padrón', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_ciclos', {
      data: [ciclo({ estado: 'borrador' }), ciclo({ id: 'otro', empresa_id: OTRA })], error: null,
    })
    const sinCiclo = await getMisEvaluaciones('yo@mpl.hn')
    expect(sinCiclo.ciclo).toBeNull()
    expect(sinCiclo.asignaciones).toEqual([])
    expect(sinCiclo.recibidas).toEqual([])
    expect(sinCiclo.yo).toEqual({ id: 'yo', nombre: 'Yo Pérez' })

    expect(sinCiclo.liderazgo).toEqual([])

    m.yo = null
    expect(await getMisEvaluaciones('nadie@mpl.hn')).toEqual({ ciclo: null, yo: null, asignaciones: [], recibidas: [], liderazgo: [] })
    m.yo = 'yo'
    m.empresa = null
    expect(await getMisEvaluaciones('nadie@mpl.hn')).toEqual({ ciclo: null, yo: null, asignaciones: [], recibidas: [], liderazgo: [] })
  })

  it('getMisEvaluaciones sin ciclo abierto elige el cerrado más reciente', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_ciclos', {
      data: [
        ciclo({ id: 'viejo', nombre: 'Viejo', estado: 'cerrado', inicio: '2024-01-01', created_at: '2024-01-01T00:00:00Z' }),
        ciclo({ id: CICLO, nombre: 'Reciente', estado: 'cerrado', inicio: '2025-01-01', created_at: '2025-01-01T00:00:00Z' }),
        ciclo({ id: 'medio', nombre: 'Medio', estado: 'cerrado', inicio: '2024-06-01', created_at: '2024-06-01T00:00:00Z' }),
      ],
      error: null,
    })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.ciclo!.nombre).toBe('Reciente')
    expect(m.sincronizar).not.toHaveBeenCalled()
  })

  it('getMisEvaluaciones con ciclo cerrado devuelve abierto: false', async () => {
    escenario({ ciclo: { estado: 'cerrado', cerrado_el: '2026-12-01T00:00:00Z' } })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.ciclo).toEqual({ id: CICLO, nombre: 'Evaluación 2026', cierre: '2099-12-31', abierto: false })
    expect(r.asignaciones).toHaveLength(3)
  })
})

describe('getCuestionario', () => {
  it('getCuestionario devuelve null y no lanza si la lectura de la asignación falla', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', { data: null, error: { message: 'caída' } })
    const silencio = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(getCuestionario('yo@mpl.hn', A1)).resolves.toBeNull()
    silencio.mockRestore()
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])
  })

  it('getCuestionario devuelve null para una asignación ajena y para una inexistente', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [asig(AJENA, 'equipo', 'otro', 'yo'), asig('66666666-6666-4666-8666-666666666666', 'auto', 'yo', 'yo', { empresa_id: OTRA })],
      error: null,
    })
    expect(await getCuestionario('yo@mpl.hn', AJENA)).toBeNull()
    expect(await getCuestionario('yo@mpl.hn', '66666666-6666-4666-8666-666666666666')).toBeNull()
    expect(await getCuestionario('yo@mpl.hn', A1)).toBeNull()
    expect(await getCuestionario('yo@mpl.hn', 'no-es-un-uuid')).toBeNull()
    // Nunca llegó a leer respuestas de lo que no es suyo.
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])
  })

  it('getCuestionario incluye solo las preguntas cuyo flag aplica_* corresponde al tipo, ordenadas por sección y orden, con textoOtro al evaluar a otra persona', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
      data: [
        cp('q3', 'v3', { seccion_nombre: 'Equipo', seccion_orden: 2, orden: 1 }),
        cp('q2', 'v2', { orden: 2, aplica_lider: false }),
        cp('q1', 'v1', { orden: 1 }),
        cp('q4', 'v4', { aplica_auto: false, aplica_lider: false, aplica_equipo: false }),
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', {
      data: [
        version('v1', { texto: 'Yo comunico', texto_otro: 'Comunica con claridad' }),
        version('v2', { texto: 'Yo escucho', texto_otro: '' }),
        version('v3', { texto: 'Yo colaboro', texto_otro: 'Colabora' }),
        version('v4'),
      ],
      error: null,
    })
    const lider = await getCuestionario('yo@mpl.hn', A2)
    expect(lider!.preguntas.map(p => [p.id, p.seccion, p.texto])).toEqual([
      ['q1', 'Liderazgo', 'Comunica con claridad'],
      ['q3', 'Equipo', 'Colabora'],
    ])
    const auto = await getCuestionario('yo@mpl.hn', A1)
    expect(auto!.preguntas.map(p => [p.id, p.texto])).toEqual([
      ['q1', 'Yo comunico'], ['q2', 'Yo escucho'], ['q3', 'Yo colaboro'],
    ])
    const equipo = await getCuestionario('yo@mpl.hn', A3)
    // Sin texto_otro cae al texto.
    expect(equipo!.preguntas.map(p => [p.id, p.texto])).toEqual([
      ['q1', 'Comunica con claridad'], ['q2', 'Yo escucho'], ['q3', 'Colabora'],
    ])
    expect(auto!.ciclo).toEqual({ id: CICLO, nombre: 'Evaluación 2026', cierre: '2099-12-31', abierto: true })
    expect(auto!.asignacion.id).toBe(A1)
  })

  it('getCuestionario valida el rango contra la copia del ciclo (la versión congelada), no contra la versión vigente del banco', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', { data: [cp('q1', 'v-viejo')], error: null })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', {
      data: [
        version('v-viejo', { tipo: 'niveles', niveles: ['a', 'b', 'c', 'd'] }),
        version('v-nuevo', { tipo: 'niveles', niveles: ['a', 'b', 'c', 'd', 'e'] }),
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_respuestas', { data: [resp(A1, 'q1', { valor: 4 })], error: null })
    const c = await getCuestionario('yo@mpl.hn', A1)
    const p = c!.preguntas[0]!
    expect(p.niveles).toHaveLength(4)
    expect(validarRespuesta(p, { valor: 5 }).ok).toBe(false)
    expect(validarRespuesta(p, { valor: 4 }).ok).toBe(true)
    // Nunca consultó el banco vigente.
    expect(doble.de('rrhh_eval_preguntas')).toEqual([])
    // Y las respuestas son las de esa asignación, sin identidad.
    expect(c!.respuestas).toEqual([{ preguntaId: 'q1', valor: 4, sinInfo: false, comentario: '' }])
    expect(doble.de('rrhh_eval_respuestas', 'select')[0]!.filtros).toContain(`in:asignacion_id=[${A1}]`)
  })

  it('getCuestionario descarta respuestas de otra asignación o de otra empresa aunque el doble las devuelva', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_respuestas', {
      data: [resp(A1, 'q1'), resp(A3, 'q2'), resp(A1, 'q2', { empresa_id: OTRA })], error: null,
    })
    const c = await getCuestionario('yo@mpl.hn', A1)
    expect(c!.respuestas.map(r => r.preguntaId)).toEqual(['q1'])
  })
})

describe('getMisEvaluaciones: recibidas', () => {
  const E1 = '71717171-7171-4717-8717-717171717171'
  const E2 = '72727272-7272-4727-8727-727272727272'
  it('getMisEvaluaciones incluye recibidas solo con asignaciones equipo enviadas donde la persona es el evaluado, nunca una lider, nunca borradores', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asig(A1, 'auto', 'yo', 'yo'),
        asig(E1, 'equipo', 'jefe', 'yo', { estado: 'enviada', enviada_el: '2026-05-01T10:00:00Z' }),
        asig(E2, 'equipo', 'jefe2', 'yo', { estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z', firmada_el: '2026-06-02T10:00:00Z' }),
        asig('73737373-7373-4737-8737-737373737373', 'equipo', 'jefe', 'yo', { estado: 'en_curso' }),
        asig('74747474-7474-4747-8747-747474747474', 'lider', 'yo', 'yo', { estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z' }),
        asig('75757575-7575-4757-8757-757575757575', 'equipo', 'jefe', 'otro', { estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z' }),
        asig('76767676-7676-4767-8767-767676767676', 'equipo', 'jefe', 'yo', { estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z', empresa_id: OTRA }),
      ],
      error: null,
    })
    doble.lecturas.set('employees', {
      data: [persona('yo', 'Yo'), persona('jefe', 'Jefa'), persona('jefe2', 'Jefe2')], error: null,
    })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.recibidas).toEqual([
      { id: E2, cicloNombre: 'Evaluación 2026', lider: { id: 'jefe2', nombre: 'Jefe2 Pérez' }, enviadaEl: '2026-06-01T10:00:00Z', firmada: true, esLaMasReciente: true },
      { id: E1, cicloNombre: 'Evaluación 2026', lider: { id: 'jefe', nombre: 'Jefa Pérez' }, enviadaEl: '2026-05-01T10:00:00Z', firmada: false, esLaMasReciente: false },
    ])
    const lectura = doble.de('rrhh_eval_asignaciones', 'select').find(l => l.filtros.includes('eq:evaluado_id=yo'))!
    expect(lectura.filtros).toEqual(expect.arrayContaining(['eq:tipo=equipo', 'eq:evaluado_id=yo', 'eq:estado=enviada']))
  })
})

describe('getMisEvaluaciones: recibidas de otros ciclos', () => {
  it('incluye las enviadas sin firmar de otros ciclos con cicloNombre, no las firmadas, y esLaMasReciente por ciclo', async () => {
    escenario()
    const OTRO = '81818181-8181-4818-8818-818181818181'
    const x = (id: string, ciclo_id: string, extra: Record<string, unknown> = {}) =>
      asig(id, 'equipo', 'jefe', 'yo', { ciclo_id, estado: 'enviada', enviada_el: '2025-06-01T10:00:00Z', ...extra })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        x('91919191-9191-4919-8919-919191919191', CICLO, { enviada_el: '2026-06-01T10:00:00Z' }),
        x('92929292-9292-4929-8929-929292929292', OTRO),
        x('93939393-9393-4939-8939-939393939393', OTRO, { firmada_el: '2025-06-02T10:00:00Z' }),
        x('94949494-9494-4949-8949-949494949494', 'ciclo-ajeno'),
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_ciclos', {
      data: [ciclo(), ciclo({ id: OTRO, nombre: 'Evaluación 2025', estado: 'cerrado', created_at: '2025-01-01T00:00:00Z' })],
      error: null,
    })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.recibidas.map(x => [x.id.slice(0, 2), x.cicloNombre, x.firmada, x.esLaMasReciente])).toEqual([
      ['91', 'Evaluación 2026', false, true],
      ['92', 'Evaluación 2025', false, true],
    ])
    const lectura = doble.de('rrhh_eval_asignaciones', 'select').find(l => l.filtros.includes('eq:evaluado_id=yo'))!
    expect(lectura.filtros).toEqual(expect.arrayContaining(['eq:tipo=equipo', 'eq:estado=enviada']))
  })
})

describe('getMisEvaluaciones: liderazgo', () => {
  const C1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'
  const C2 = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2'
  const C3 = 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3'
  const C4 = 'a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4'
  const id = (n: number) => `b${n}b${n}b${n}b${n}-b${n}b${n}-4b${n}b-8b${n}b-b${n}b${n}b${n}b${n}b${n}b${n}`

  it('getMisEvaluaciones.liderazgo solo incluye ciclos cerrados con asignaciones equipo propias, nunca ciclos abiertos y nunca lee asignaciones lider', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_ciclos', {
      data: [
        ciclo(),
        ciclo({ id: C1, nombre: 'Cerrado con equipo', estado: 'cerrado', created_at: '2025-06-01T00:00:00Z' }),
        ciclo({ id: C2, nombre: 'Cerrado solo lider', estado: 'cerrado', created_at: '2025-03-01T00:00:00Z' }),
        ciclo({ id: C3, nombre: 'Cerrado de otro líder', estado: 'cerrado', created_at: '2025-01-01T00:00:00Z' }),
        ciclo({ id: C4, nombre: 'Cerrado de otra empresa', estado: 'cerrado', empresa_id: OTRA, created_at: '2025-02-01T00:00:00Z' }),
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        // En el ciclo ABIERTO tiene equipo propia: no cuenta.
        asig(A3, 'equipo', 'yo', 'sub'),
        asig(id(1), 'equipo', 'yo', 'sub', { ciclo_id: C1, estado: 'enviada' }),
        asig(id(2), 'equipo', 'yo', 'sub2', { ciclo_id: C1 }),
        // Solo evaluó a su líder, o la evaluaron a ella: no es líder en ese ciclo.
        asig(id(3), 'lider', 'yo', 'jefe', { ciclo_id: C2, estado: 'enviada' }),
        asig(id(4), 'lider', 'sub', 'yo', { ciclo_id: C2, estado: 'enviada' }),
        asig(id(5), 'equipo', 'jefe', 'yo', { ciclo_id: C2, estado: 'enviada' }),
        // Equipo de otra persona.
        asig(id(6), 'equipo', 'otro', 'sub', { ciclo_id: C3, estado: 'enviada' }),
        // Ciclo y asignación de otra empresa.
        asig(id(7), 'equipo', 'yo', 'sub', { ciclo_id: C4, empresa_id: OTRA }),
      ],
      error: null,
    })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.liderazgo).toEqual([{ cicloId: C1, cicloNombre: 'Cerrado con equipo' }])

    // Ninguna lectura de asignaciones pide tipo lider; la de liderazgo pide equipo y evaluador = yo.
    const lecturas = doble.de('rrhh_eval_asignaciones', 'select')
    expect(lecturas.some(l => l.filtros.includes('eq:tipo=lider'))).toBe(false)
    const deLiderazgo = lecturas.filter(l => l.filtros.includes('eq:tipo=equipo') && !l.filtros.some(f => f.startsWith('eq:evaluado_id=')))
    expect(deLiderazgo).toHaveLength(1)
    expect(deLiderazgo[0]!.filtros).toContain('eq:evaluador_id=yo')
    expect(deLiderazgo[0]!.columnas).not.toMatch(/enviada_el|comentario|plan_accion|firmada_el/)

    // Respaldo de fuente: la cadena de liderazgo filtra equipo y evaluador, y nada pide 'lider'.
    const fuente = readFileSync(new URL('./mis-evaluaciones-server.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    const cadenas = fuente.split(/(?=\.tabla\(\s*['"])/).slice(1).filter(x => /^\.tabla\(\s*['"]rrhh_eval_asignaciones['"]/.test(x))
    const equipoPropias = cadenas.filter(c => /\.eq\(\s*['"]tipo['"],\s*['"]equipo['"]/.test(c) && /\.eq\(\s*['"]evaluador_id['"]/.test(c))
    expect(equipoPropias).toHaveLength(1)
    for (const c of cadenas) expect(c).not.toMatch(/['"]lider['"]/)
  })

  it('getMisEvaluaciones.liderazgo sin ciclos cerrados es vacío y no hace la lectura', async () => {
    escenario()
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.liderazgo).toEqual([])
    expect(doble.de('rrhh_eval_asignaciones', 'select')
      .some(l => l.filtros.includes('eq:tipo=equipo') && l.filtros.includes('eq:evaluador_id=yo'))).toBe(false)
  })

  it('getMisEvaluaciones.liderazgo incluye el ciclo cerrado elegido, del más reciente al más antiguo', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_ciclos', {
      data: [
        ciclo({ id: C1, nombre: 'Viejo', estado: 'cerrado', created_at: '2024-01-01T00:00:00Z', inicio: '2024-01-01' }),
        ciclo({ estado: 'cerrado', nombre: 'Reciente', created_at: '2026-01-01T00:00:00Z' }),
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [asig(A3, 'equipo', 'yo', 'sub'), asig(id(1), 'equipo', 'yo', 'sub', { ciclo_id: C1 })],
      error: null,
    })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.liderazgo).toEqual([{ cicloId: CICLO, cicloNombre: 'Reciente' }, { cicloId: C1, cicloNombre: 'Viejo' }])
  })
})

describe('getCuestionario de una asignación equipo', () => {
  const POLITICAS = {
    activa: [{ clave: 'desempeno.autoevaluacion', valor: 1 }],
    visible: [{ clave: 'desempeno.autoevaluacion', valor: 1 }, { clave: 'desempeno.autoevaluacion_visible_antes', valor: 1 }],
    apagada: [],
  }
  const montar = (politica: { clave: string; valor: number }[], estadoAuto: string | null, equipo: Record<string, unknown> = {}) => {
    escenario()
    doble.lecturas.set('rrhh_politicas', { data: politica, error: null })
    const filas = [
      asig(A3, 'equipo', 'yo', 'sub', equipo),
      ...(estadoAuto ? [asig(A1, 'auto', 'sub', 'sub', { estado: estadoAuto })] : []),
    ]
    doble.lecturas.set('rrhh_eval_asignaciones', { data: filas, error: null })
    doble.lecturas.set('rrhh_eval_respuestas', { data: [resp(A1, 'q1', { valor: 5 }), resp(A3, 'q1', { valor: 2 })], error: null })
  }

  it('getCuestionario de una asignación equipo incluye autoevaluacionDeLaPersona solo cuando la política lo permite (cuatro combinaciones)', async () => {
    const caso = async (politica: { clave: string; valor: number }[], estado: string | null) => {
      doble.reiniciar()
      montar(politica, estado)
      return (await getCuestionario('yo@mpl.hn', A3))!.autoevaluacionDeLaPersona
    }
    const con = { respuestas: [{ preguntaId: 'q1', valor: 5, sinInfo: false, comentario: '' }] }
    expect(await caso(POLITICAS.activa, 'enviada')).toEqual(con)
    expect(await caso(POLITICAS.activa, 'en_curso')).toBeNull()
    expect(await caso(POLITICAS.visible, 'en_curso')).toEqual(con)
    expect(await caso(POLITICAS.apagada, 'enviada')).toBeNull()
    expect(await caso(POLITICAS.visible, null)).toBeNull()
  })

  it('getCuestionario de equipo incluye notas y firmada; para auto y lider son null y falso', async () => {
    montar(POLITICAS.activa, 'enviada', { comentario_jefatura: 'Muy bien', plan_accion: 'Capacitar', firmada_el: '2026-06-02T10:00:00Z' })
    const equipo = (await getCuestionario('yo@mpl.hn', A3))!
    expect(equipo.notas).toEqual({ comentario: 'Muy bien', plan: 'Capacitar' })
    expect(equipo.firmada).toBe(true)

    doble.reiniciar()
    escenario()
    for (const id of [A1, A2]) {
      const c = (await getCuestionario('yo@mpl.hn', id))!
      expect(c.autoevaluacionDeLaPersona).toBeNull()
      expect(c.notas).toBeNull()
      expect(c.firmada).toBe(false)
    }
    // Para auto y lider no se consultó la política ni la autoevaluación de nadie más.
    expect(doble.de('rrhh_politicas')).toEqual([])
    // La autoevaluación pregunta además por las recibidas (equipo con evaluado_id = la persona), la del
    // bloqueo por firma; el resto de lecturas sigue acotado por evaluador.
    expect(doble.de('rrhh_eval_asignaciones', 'select')
      .filter(l => !l.filtros.includes('eq:evaluado_id=yo') || l.filtros.includes('eq:evaluador_id=yo'))
      .every(l => l.filtros.includes('eq:evaluador_id=yo'))).toBe(true)
  })

  it('getCuestionario de la autoevaluación sale bloqueada por firma solo si la persona firmó una evaluación de equipo enviada de ESTE ciclo; la lider nunca', async () => {
    const OTRO = '82828282-8282-4828-8828-828282828282'
    const E1 = '95959595-9595-4959-8959-959595959595'
    const enviada = { estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z' }
    const firmada = { ...enviada, firmada_el: '2026-06-02T10:00:00Z' }
    const bloqueada = async (id: string, otras: ReturnType<typeof asig>[]) => {
      doble.reiniciar()
      escenario()
      doble.lecturas.set('rrhh_eval_asignaciones', {
        data: [asig(A1, 'auto', 'yo', 'yo'), asig(A2, 'lider', 'yo', 'jefe'), ...otras], error: null,
      })
      return (await getCuestionario('yo@mpl.hn', id))!.bloqueadaPorFirma
    }
    // Firmó la que le hizo su jefa en este ciclo: la auto queda fija.
    expect(await bloqueada(A1, [asig(E1, 'equipo', 'jefe', 'yo', firmada)])).toBe(true)
    // Sin firmar, firmada de otra persona, de otro ciclo, o donde ella es la evaluadora: no.
    expect(await bloqueada(A1, [asig(E1, 'equipo', 'jefe', 'yo', enviada)])).toBe(false)
    expect(await bloqueada(A1, [asig(E1, 'equipo', 'jefe', 'otro', firmada)])).toBe(false)
    expect(await bloqueada(A1, [asig(E1, 'equipo', 'jefe', 'yo', { ...firmada, ciclo_id: OTRO })])).toBe(false)
    expect(await bloqueada(A1, [asig(E1, 'equipo', 'yo', 'sub', firmada)])).toBe(false)
    // La lider nunca, ni con una firmada de la persona en el mismo ciclo; y no lee las recibidas.
    expect(await bloqueada(A2, [asig(E1, 'equipo', 'jefe', 'yo', firmada)])).toBe(false)
    expect(doble.de('rrhh_eval_asignaciones', 'select').some(l => l.filtros.includes('eq:evaluado_id=yo'))).toBe(false)
  })

  it('getCuestionario de equipo: bloqueadaPorFirma es igual a firmada', async () => {
    montar(POLITICAS.activa, 'enviada', { firmada_el: '2026-06-02T10:00:00Z' })
    const c = (await getCuestionario('yo@mpl.hn', A3))!
    expect([c.firmada, c.bloqueadaPorFirma]).toEqual([true, true])
    doble.reiniciar()
    montar(POLITICAS.activa, 'enviada')
    const d = (await getCuestionario('yo@mpl.hn', A3))!
    expect([d.firmada, d.bloqueadaPorFirma]).toEqual([false, false])
  })

  it('la carga de la ruta de acciones (sin conAutoDeLaPersona) no lee política, ni la autoevaluación, ni respuestas ajenas', async () => {
    montar(POLITICAS.visible, 'enviada')
    const c = (await cargarAsignacionPropia('yo@mpl.hn', A3, { conRespuestas: true }))!
    expect(c.autoevaluacionDeLaPersona).toBeNull()
    expect(c.notas).toEqual({ comentario: '', plan: '' })
    expect(doble.de('rrhh_politicas')).toEqual([])
    expect(doble.de('rrhh_eval_asignaciones', 'select').every(l => l.filtros.includes('eq:evaluador_id=yo'))).toBe(true)
    expect(doble.de('rrhh_eval_respuestas', 'select').map(l => l.filtros.find(f => f.startsWith('in:asignacion_id='))))
      .toEqual([`in:asignacion_id=[${A3}]`])
    const con = (await cargarAsignacionPropia('yo@mpl.hn', A3, { conRespuestas: true, conAutoDeLaPersona: true }))!
    expect(con.autoevaluacionDeLaPersona).not.toBeNull()
  })

  it('las respuestas de la autoevaluación que ve el líder se leen por el asignacion_id de la autoevaluación verificada del evaluado de ESA evaluación', async () => {
    montar(POLITICAS.activa, 'enviada')
    // Una autoevaluación de otra persona y una lider en la respuesta de la base nunca se usan.
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asig(A3, 'equipo', 'yo', 'sub'),
        asig(A1, 'auto', 'sub', 'sub', { estado: 'enviada' }),
        asig(AJENA, 'auto', 'otro', 'otro', { estado: 'enviada' }),
        asig('77777777-7777-4777-8777-777777777777', 'lider', 'sub', 'yo', { estado: 'enviada' }),
      ],
      error: null,
    })
    await getCuestionario('yo@mpl.hn', A3)
    const lecturas = doble.de('rrhh_eval_asignaciones', 'select')
    const deAuto = lecturas.find(l => l.filtros.includes('eq:tipo=auto'))!
    expect(deAuto.filtros).toEqual(expect.arrayContaining(['eq:evaluador_id=sub', 'eq:evaluado_id=sub', `eq:ciclo_id=${CICLO}`]))
    const pedidos = doble.de('rrhh_eval_respuestas', 'select').map(l => l.filtros.find(f => f.startsWith('in:asignacion_id=')))
    expect(pedidos).toEqual([`in:asignacion_id=[${A3}]`, `in:asignacion_id=[${A1}]`])
  })
})

describe('anonimato en la lectura de quien responde', () => {
  const asignacionesPedidas = () => doble.de('rrhh_eval_asignaciones', 'select')
  const respuestasPedidas = () => doble.de('rrhh_eval_respuestas', 'select')
  /** Los ids de `in:asignacion_id=[a|b]` de un select de respuestas. */
  const idsPedidos = (filtros: string[]) => {
    const f = filtros.find(x => x.startsWith('in:asignacion_id=['))
    return f ? f.slice('in:asignacion_id=['.length, -1).split('|') : null
  }

  it('toda lectura de asignaciones de getMisEvaluaciones y de getCuestionario lleva el filtro evaluador_id de la persona de la sesión', async () => {
    escenario()
    await getMisEvaluaciones('yo@mpl.hn')
    await getCuestionario('yo@mpl.hn', A2)
    const lecturas = asignacionesPedidas()
    // Mis asignaciones, las recibidas (equipo con evaluado_id = la persona) y la asignación del cuestionario.
    expect(lecturas).toHaveLength(3)
    const recibidas = lecturas.filter(l => !l.filtros.includes('eq:evaluador_id=yo'))
    expect(recibidas).toHaveLength(1)
    expect(recibidas[0]!.filtros).toEqual(expect.arrayContaining(['eq:tipo=equipo', 'eq:evaluado_id=yo', 'eq:estado=enviada']))
    // La del cuestionario además pide solo esa asignación.
    expect(lecturas[2]!.filtros).toContain(`eq:evaluador_id=yo`)
    expect(lecturas[2]!.filtros).toContain(`eq:id=${A2}`)
  })

  it('toda lectura de respuestas lleva el filtro asignacion_id limitado a asignaciones ya comprobadas como propias', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [asig(A1, 'auto', 'yo', 'yo'), asig(A2, 'lider', 'yo', 'jefe'), asig(AJENA, 'equipo', 'otro', 'yo')],
      error: null,
    })
    await getMisEvaluaciones('yo@mpl.hn')
    const lista = respuestasPedidas()
    expect(lista.length).toBeGreaterThan(0)
    for (const l of lista) {
      const ids = idsPedidos(l.filtros)
      expect(ids).not.toBeNull()
      // Solo las propias; la ajena que el doble devolvió nunca se usa para leer respuestas.
      expect(ids!.every(id => [A1, A2].includes(id))).toBe(true)
    }

    doble.reiniciar()
    escenario()
    await getCuestionario('yo@mpl.hn', A2)
    const unica = respuestasPedidas()
    expect(unica).toHaveLength(1)
    expect(idsPedidos(unica[0]!.filtros)).toEqual([A2])
    // El SELECT de respuestas no trae al evaluador.
    expect(unica[0]!.columnas).not.toMatch(/evaluador/)
  })

  it('respaldo de código fuente: cada cadena sobre rrhh_eval_asignaciones filtra por evaluador_id y cada una sobre rrhh_eval_respuestas por asignacion_id', () => {
    const fuente = readFileSync(new URL('./mis-evaluaciones-server.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    // Cada `.tabla(...)` va desde su apertura hasta la siguiente `.tabla(` (o el final), sin ventana fija.
    const trozos = fuente.split(/(?=\.tabla\(\s*['"])/).slice(1)
    const de = (tabla: string) => trozos.filter(x => new RegExp(`^\\.tabla\\(\\s*['"]${tabla}['"]`).test(x))
    const asignaciones = de('rrhh_eval_asignaciones')
    const respuestas = de('rrhh_eval_respuestas')
    // Cinco cadenas: mis asignaciones del ciclo, una asignación propia, las recibidas (equipo con
    // evaluado_id = la persona), la autoevaluación de la persona evaluada (evaluador = evaluado) y,
    // desde la parte 3b, mis asignaciones equipo como evaluadora (los ciclos de «liderazgo»).
    expect(asignaciones.length).toBe(5)
    expect(respuestas.length).toBe(1)
    const evaluador = /\.eq\(\s*['"]evaluador_id['"]/
    const recibidas = (c: string) => /\.eq\(\s*['"]tipo['"],\s*['"]equipo['"]/.test(c) && /\.eq\(\s*['"]evaluado_id['"]/.test(c)
    for (const c of asignaciones) expect(evaluador.test(c) || recibidas(c)).toBe(true)
    // Ninguna lectura nueva pide asignaciones lider.
    for (const c of asignaciones) expect(c).not.toMatch(/['"]lider['"]/)
    expect(asignaciones.filter(c => !recibidas(c)).length).toBe(4)
    for (const c of asignaciones.filter(c => !recibidas(c))) expect(c).toMatch(evaluador)
    for (const c of respuestas) expect(c).toMatch(/\.(eq|in)\(\s*['"]asignacion_id['"]/)
    expect(fuente).not.toMatch(/\.from\(\s*['"]rrhh_eval_respuestas/)
  })
})
