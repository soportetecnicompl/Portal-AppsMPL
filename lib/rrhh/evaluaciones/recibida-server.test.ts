import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { doble } from '../pulse/doble-supabase'

const m = vi.hoisted(() => ({ empresa: 'emp-mpl' as string | null, yo: 'yo' as string | null }))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/empresas/guard', () => ({ empresaDelSolicitante: async () => m.empresa }))
vi.mock('@/lib/rrhh/guard', () => ({ miColaboradorId: async () => m.yo }))

const { getRecibida } = await import('./recibida-server')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'
const CICLO = '51515151-5151-4515-8515-515151515151'
const AUTO = '61616161-6161-4616-8616-616161616161'
const R1 = '62626262-6262-4626-8626-626262626262'
const R2 = '63636363-6363-4636-8636-636363636363'
const LIDERA = '64646464-6464-4646-8646-646464646464'
const INEXISTENTE = '65656565-6565-4656-8656-656565656565'

const ciclo = (extra: Record<string, unknown> = {}) => ({
  id: CICLO, empresa_id: EMP, nombre: 'Evaluación 2026', inicio: '2026-01-01', cierre: '2099-12-31',
  estado: 'abierto', abierto_el: '2026-01-02T00:00:00Z', cerrado_el: null, created_at: '2026-01-01T00:00:00Z', ...extra,
})
const asig = (id: string, tipo: string, evaluador_id: string, evaluado_id: string, extra: Record<string, unknown> = {}) => (
  {
    id, ciclo_id: CICLO, empresa_id: EMP, tipo, estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z',
    evaluador_id, evaluado_id, comentario_jefatura: '', plan_accion: '', firmada_el: null, comentario_colaborador: '', ...extra,
  }
)
const persona = (id: string, first_name: string, extra: Record<string, unknown> = {}) => (
  { id, first_name, last_name: 'Pérez', puesto_id: 'pu1', empresa_id: EMP, ...extra }
)
const cp = (id: string, version_id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, ciclo_id: CICLO, version_id, seccion_nombre: 'Liderazgo', seccion_orden: 1, orden: 1,
  aplica_auto: true, aplica_lider: true, aplica_equipo: true, ...extra,
})
const version = (id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, texto: `Yo ${id}`, texto_otro: `Él ${id}`, tipo: 'escala5', niveles: [],
  obligatoria: true, permite_sin_info: true, ...extra,
})
const resp = (asignacion_id: string, ciclo_pregunta_id: string, extra: Record<string, unknown> = {}) => (
  { asignacion_id, empresa_id: EMP, ciclo_pregunta_id, valor: 3, sin_info: false, comentario: '', ...extra }
)

function escenario(opts: { asignaciones?: Record<string, unknown>[]; ciclo?: Record<string, unknown> } = {}) {
  doble.lecturas.set('rrhh_eval_ciclos', { data: [ciclo(opts.ciclo)], error: null })
  doble.lecturas.set('rrhh_eval_asignaciones', {
    data: opts.asignaciones ?? [
      asig(AUTO, 'auto', 'yo', 'yo'),
      asig(R1, 'equipo', LIDERA, 'yo', { comentario_jefatura: 'Buen año', plan_accion: 'Delegar más' }),
      asig(AUTO.replace('6161', '7171'), 'lider', 'yo', LIDERA),
    ],
    error: null,
  })
  doble.lecturas.set('employees', { data: [persona('yo', 'Yo'), persona(LIDERA, 'Lidera')], error: null })
  doble.lecturas.set('rrhh_puestos', { data: [{ id: 'pu1', empresa_id: EMP, nombre: 'Gerente' }], error: null })
  doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
    data: [cp('q1', 'v1'), cp('q2', 'v2', { orden: 2 }), cp('q3', 'v3', { orden: 3, seccion_nombre: 'Equipo', seccion_orden: 2 }),
      cp('q4', 'v4', { orden: 4, aplica_auto: false, aplica_equipo: false })],
    error: null,
  })
  doble.lecturas.set('rrhh_eval_pregunta_versiones', {
    data: [version('v1'), version('v2'), version('v3'), version('v4')], error: null,
  })
  doble.lecturas.set('rrhh_eval_respuestas', {
    data: [
      resp(AUTO, 'q1', { valor: 4 }), resp(AUTO, 'q2', { valor: 2 }), resp(AUTO, 'q3', { valor: 5 }),
      resp(R1, 'q1', { valor: 3 }), resp(R1, 'q2', { valor: null, sin_info: true }), resp(R1, 'q3', { valor: 4, comentario: 'Bien' }),
    ],
    error: null,
  })
}

beforeEach(() => {
  doble.reiniciar()
  m.empresa = EMP
  m.yo = 'yo'
})

describe('getRecibida', () => {
  it('getRecibida devuelve null para la asignación de otra persona, de otra empresa, de tipo lider/auto, no enviada e inexistente, sin leer respuestas', async () => {
    const casos: [string, Record<string, unknown>[]][] = [
      ['otra persona', [asig(R1, 'equipo', LIDERA, 'otro')]],
      ['otra empresa', [asig(R1, 'equipo', LIDERA, 'yo', { empresa_id: OTRA })]],
      ['lider', [asig(R1, 'lider', 'yo', 'yo')]],
      ['auto', [asig(R1, 'auto', 'yo', 'yo')]],
      ['no enviada', [asig(R1, 'equipo', LIDERA, 'yo', { estado: 'en_curso', enviada_el: null })]],
      ['inexistente', [asig(R2, 'equipo', LIDERA, 'yo')]],
    ]
    for (const [, asignaciones] of casos) {
      doble.reiniciar()
      escenario({ asignaciones })
      expect(await getRecibida('yo@mpl.hn', R1)).toBeNull()
      expect(doble.de('rrhh_eval_respuestas')).toEqual([])
    }
    doble.reiniciar()
    escenario()
    expect(await getRecibida('yo@mpl.hn', INEXISTENTE)).toBeNull()
    expect(await getRecibida('yo@mpl.hn', 'no-es-un-uuid')).toBeNull()
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])
    m.yo = null
    expect(await getRecibida('yo@mpl.hn', R1)).toBeNull()
  })

  it('getRecibida devuelve las dos columnas alineadas por pregunta con el texto de la copia congelada del ciclo y promedios por sección sin sinInfo', async () => {
    escenario()
    const r = (await getRecibida('yo@mpl.hn', R1))!
    expect(r.asignacionId).toBe(R1)
    expect(r.ciclo).toEqual({ id: CICLO, nombre: 'Evaluación 2026', cierre: '2099-12-31', estado: 'abierto' })
    expect(r.lider).toEqual({ nombre: 'Lidera Pérez', puesto: 'Gerente' })
    // q4 no aplica a la evaluación hacia abajo: no se compara. El texto es el de la persona ('auto').
    // q4 no aplica a ninguna de las dos columnas.
    expect(r.filas.map(f => [f.preguntaId, f.seccion, f.texto])).toEqual([
      ['q1', 'Liderazgo', 'Yo v1'], ['q2', 'Liderazgo', 'Yo v2'], ['q3', 'Equipo', 'Yo v3'],
    ])
    expect(r.filas[0]!.auto).toEqual({ valor: 4, sinInfo: false, comentario: '' })
    expect(r.filas[0]!.lider).toEqual({ valor: 3, sinInfo: false, comentario: '' })
    expect(r.filas[1]!.lider).toEqual({ valor: null, sinInfo: true, comentario: '' })
    expect(r.filas[2]!.lider!.comentario).toBe('Bien')
    // «sin información» no entra al promedio de la sección.
    expect(r.promedios).toEqual([
      { seccion: 'Liderazgo', auto: 3, lider: 3 },
      { seccion: 'Equipo', auto: 5, lider: 4 },
    ])
    expect(r.comentarioJefatura).toBe('Buen año')
    expect(r.planAccion).toBe('Delegar más')
    expect(r.enviadaEl).toBe('2026-06-01T10:00:00Z')
    expect(r.firmadaEl).toBeNull()
    expect(r.puedeFirmar).toBe(true)
    // Las respuestas se pidieron solo de la autoevaluación de la persona y de esa asignación.
    const ids = doble.de('rrhh_eval_respuestas', 'select')[0]!.filtros.find(f => f.startsWith('in:asignacion_id='))
    expect(ids).toBe(`in:asignacion_id=[${R1}|${AUTO}]`)
  })

  it('getRecibida marca esLaMasReciente con dos evaluaciones del mismo ciclo y puedeFirmar falso si la autoevaluación no está enviada, si ya firmó o si no es la más reciente', async () => {
    const dos = [
      asig(AUTO, 'auto', 'yo', 'yo'),
      asig(R1, 'equipo', LIDERA, 'yo', { enviada_el: '2026-05-01T10:00:00Z' }),
      asig(R2, 'equipo', 'lider-b', 'yo', { enviada_el: '2026-06-01T10:00:00Z' }),
    ]
    escenario({ asignaciones: dos })
    const vieja = (await getRecibida('yo@mpl.hn', R1))!
    const nueva = (await getRecibida('yo@mpl.hn', R2))!
    expect([vieja.esLaMasReciente, nueva.esLaMasReciente]).toEqual([false, true])
    expect([vieja.puedeFirmar, nueva.puedeFirmar]).toEqual([false, true])

    doble.reiniciar()
    escenario({ asignaciones: [asig(AUTO, 'auto', 'yo', 'yo', { estado: 'en_curso', enviada_el: null }), asig(R1, 'equipo', LIDERA, 'yo')] })
    const sinAuto = (await getRecibida('yo@mpl.hn', R1))!
    expect([sinAuto.autoevaluacionEnviada, sinAuto.puedeFirmar]).toEqual([false, false])

    doble.reiniciar()
    escenario({ asignaciones: [asig(AUTO, 'auto', 'yo', 'yo'), asig(R1, 'equipo', LIDERA, 'yo', { firmada_el: '2026-06-02T10:00:00Z', comentario_colaborador: 'De acuerdo' })] })
    const firmada = (await getRecibida('yo@mpl.hn', R1))!
    expect([firmada.firmadaEl, firmada.comentarioColaborador, firmada.puedeFirmar]).toEqual(['2026-06-02T10:00:00Z', 'De acuerdo', false])

    // Sin autoevaluación en el ciclo: tampoco se puede firmar.
    doble.reiniciar()
    escenario({ asignaciones: [asig(R1, 'equipo', LIDERA, 'yo')] })
    const sinFila = (await getRecibida('yo@mpl.hn', R1))!
    expect([sinFila.autoevaluacionEnviada, sinFila.puedeFirmar]).toEqual([false, false])
    expect(sinFila.filas[0]!.auto).toBeNull()
  })

  it('getRecibida compara con la unión de preguntas: una que solo aplica al líder muestra su respuesta y comentario con auto null', async () => {
    escenario()
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
      data: [cp('q1', 'v1'), cp('q5', 'v5', { orden: 2, aplica_auto: false }), cp('q6', 'v6', { orden: 3, aplica_equipo: false })],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', { data: [version('v1'), version('v5'), version('v6')], error: null })
    doble.lecturas.set('rrhh_eval_respuestas', {
      data: [resp(AUTO, 'q1', { valor: 4 }), resp(AUTO, 'q6', { valor: 2 }), resp(R1, 'q1'), resp(R1, 'q5', { valor: 5, comentario: 'Solo del líder' })],
      error: null,
    })
    const r = (await getRecibida('yo@mpl.hn', R1))!
    expect(r.filas.map(f => f.preguntaId)).toEqual(['q1', 'q5', 'q6'])
    expect(r.filas[1]!.auto).toBeNull()
    expect(r.filas[1]!.lider).toEqual({ valor: 5, sinInfo: false, comentario: 'Solo del líder' })
    expect(r.filas[2]!.lider).toBeNull()
    expect(r.filas[2]!.auto!.valor).toBe(2)
  })

  it('getRecibida con el ciclo cerrado devuelve estado cerrado y sigue permitiendo firmar', async () => {
    escenario({ ciclo: { estado: 'cerrado', cerrado_el: '2026-12-01T00:00:00Z' } })
    const r = (await getRecibida('yo@mpl.hn', R1))!
    expect(r.ciclo.estado).toBe('cerrado')
    expect(r.puedeFirmar).toBe(true)
  })
})

describe('anonimato de recibida-server', () => {
  it('toda lectura de asignaciones filtra tipo equipo o la autoevaluación de la persona, nunca lider', async () => {
    escenario()
    await getRecibida('yo@mpl.hn', R1)
    const lecturas = doble.de('rrhh_eval_asignaciones', 'select')
    expect(lecturas.length).toBeGreaterThan(0)
    for (const l of lecturas) {
      const esEquipo = l.filtros.includes('eq:tipo=equipo') && l.filtros.includes('eq:evaluado_id=yo')
      const esAuto = l.filtros.includes(`eq:ciclo_id=${CICLO}`) && l.filtros.includes('eq:tipo=auto') && l.filtros.includes('eq:evaluador_id=yo') && l.filtros.includes('eq:evaluado_id=yo')
      expect(esEquipo || esAuto).toBe(true)
      expect(l.filtros).not.toContain('eq:tipo=lider')
    }
    // Y nunca se leyeron respuestas de la asignación lider que el doble devolvió.
    for (const l of doble.de('rrhh_eval_respuestas', 'select')) {
      expect(l.filtros.find(f => f.startsWith('in:asignacion_id='))).toBe(`in:asignacion_id=[${R1}|${AUTO}]`)
    }
  })

  it('respaldo de código fuente: recibida-server no abre cadenas de asignaciones ni de respuestas por su cuenta y no menciona asignaciones lider', () => {
    const fuente = readFileSync(new URL('./recibida-server.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(fuente).not.toMatch(/\.tabla\(\s*['"]rrhh_eval_asignaciones/)
    expect(fuente).not.toMatch(/\.tabla\(\s*['"]rrhh_eval_respuestas/)
    expect(fuente).not.toMatch(/\.from\(/)
    expect(fuente).not.toMatch(/['"]lider['"]/)
  })
})
