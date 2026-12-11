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

const { getMisEvaluaciones, getCuestionario } = await import('./mis-evaluaciones-server')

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
    expect(sinCiclo.yo).toEqual({ id: 'yo', nombre: 'Yo Pérez' })

    m.yo = null
    expect(await getMisEvaluaciones('nadie@mpl.hn')).toEqual({ ciclo: null, yo: null, asignaciones: [] })
    m.yo = 'yo'
    m.empresa = null
    expect(await getMisEvaluaciones('nadie@mpl.hn')).toEqual({ ciclo: null, yo: null, asignaciones: [] })
  })

  it('getMisEvaluaciones con ciclo cerrado devuelve abierto: false', async () => {
    escenario({ ciclo: { estado: 'cerrado', cerrado_el: '2026-12-01T00:00:00Z' } })
    const r = await getMisEvaluaciones('yo@mpl.hn')
    expect(r.ciclo).toEqual({ id: CICLO, nombre: 'Evaluación 2026', cierre: '2099-12-31', abierto: false })
    expect(r.asignaciones).toHaveLength(3)
  })
})

describe('getCuestionario', () => {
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

describe('anonimato en la lectura de quien responde', () => {
  const fuente = readFileSync(new URL('./mis-evaluaciones-server.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

  it('las lecturas de respuestas de tipo=lider nunca se piden con asignacion_id ni evaluador_id en el SELECT hacia pantallas de terceros: solo se consulta rrhh_eval_respuestas filtrando por la asignacion_id de una asignación ya comprobada como propia', () => {
    // Cada consulta a rrhh_eval_respuestas filtra por asignacion_id en la misma cadena.
    const consultas = [...fuente.matchAll(/'rrhh_eval_respuestas'[\s\S]{0,400}?(?=\n\s*\n|\n\s*(?:const|let|return|for|if|\}))/g)]
    expect(consultas.length).toBeGreaterThan(0)
    for (const c of consultas) expect(c[0]).toMatch(/\.(eq|in)\('asignacion_id'/)
    // Ninguna consulta a respuestas pasa por la lista de asignaciones de otras personas: las
    // asignaciones se piden siempre acotadas al evaluador (la persona que consulta).
    const deAsignaciones = [...fuente.matchAll(/'rrhh_eval_asignaciones'[\s\S]{0,300}?\n\s*\n/g)]
    expect(deAsignaciones.length).toBeGreaterThan(0)
    for (const c of deAsignaciones) expect(c[0]).toMatch(/\.eq\('evaluador_id'/)
    // Lo que sale hacia fuera nunca lleva el evaluador ni el id de asignación junto a respuestas.
    expect(fuente).not.toMatch(/interface RespuestaDada[\s\S]*asignacionId/)
    expect(fuente).not.toMatch(/from\(['"]rrhh_eval_respuestas/)
  })
})
