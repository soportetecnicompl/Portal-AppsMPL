import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { doble } from '../pulse/doble-supabase'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

const m = vi.hoisted(() => ({ empresa: 'emp-mpl' as string | null, yo: '11111111-1111-4111-8111-111111111111' as string | null }))
vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/empresas/guard', () => ({ empresaDelSolicitante: async () => m.empresa }))
vi.mock('@/lib/rrhh/guard', () => ({ miColaboradorId: async () => m.yo }))

const { getResultadosDeMiLiderazgo, getResultadosDeLiderParaRrhh, getLideresDelCiclo } = await import('./resultados-server')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'
const YO = '11111111-1111-4111-8111-111111111111'
const OTRO_LIDER = '22222222-2222-4222-8222-222222222222'
const LIDER_AISA = '33333333-3333-4333-8333-333333333333'
const CICLO = '51515151-5151-4515-8515-515151515151'
const CICLO_VIEJO = '52525252-5252-4525-8525-525252525252'
const CICLO_AISA = '53535353-5353-4535-8535-535353535353'
const INEXISTENTE = '59595959-5959-4595-8595-595959595959'
const A = (n: number) => `a${n}a${n}a${n}a${n}-0000-4000-8000-00000000000${n}`

const COLS_LIDER = 'id, evaluado_id, ciclo_id, estado'
const COLS_RESP = 'ciclo_pregunta_id, valor, sin_info, comentario'
const AVISO_CERRADO = 'Los resultados se publican cuando el ciclo se cierra'
const AVISO_POCAS = 'Aún no hay suficientes respuestas para proteger el anonimato'

const ciclo = (id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, nombre: `Ciclo ${id.slice(0, 4)}`, inicio: '2026-01-01', cierre: '2026-11-30',
  estado: 'cerrado', abierto_el: '2026-01-02T00:00:00Z', cerrado_el: '2026-12-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', ...extra,
})
/** Lo que la base tiene: filas completas, con columnas de autoría que el código nunca debe dejar salir. */
const asig = (id: string, evaluado_id: string, extra: Record<string, unknown> = {}) => ({
  id, ciclo_id: CICLO, empresa_id: EMP, tipo: 'lider', estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z',
  evaluador_id: `evaluador-${id}`, evaluado_id, created_at: '2026-01-02T00:00:00Z', updated_at: '2026-06-01T10:00:00Z', ...extra,
})
const persona = (id: string, first_name: string, extra: Record<string, unknown> = {}) => (
  { id, first_name, last_name: 'Pérez', puesto_id: null, empresa_id: EMP, email: `${first_name}@mpl.hn`, ...extra }
)
const cp = (id: string, version_id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, ciclo_id: CICLO, version_id, seccion_nombre: 'Liderazgo', seccion_orden: 1, orden: 1,
  aplica_auto: false, aplica_lider: true, aplica_equipo: false, ...extra,
})
const version = (id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, texto: `Yo ${id}`, texto_otro: `Mi líder ${id}`, tipo: 'escala5', niveles: [],
  obligatoria: true, permite_sin_info: true, ...extra,
})
const resp = (asignacion_id: string, ciclo_pregunta_id: string, valor: number | null, extra: Record<string, unknown> = {}) => ({
  asignacion_id, empresa_id: EMP, ciclo_pregunta_id, valor, sin_info: false, comentario: '',
  created_at: '2026-06-01T10:00:00Z', updated_at: '2026-06-01T10:00:00Z', ...extra,
})

function escenario(opts: { ciclos?: Record<string, unknown>[]; asignaciones?: Record<string, unknown>[]; respuestas?: Record<string, unknown>[] } = {}) {
  doble.lecturas.set('rrhh_eval_ciclos', { data: opts.ciclos ?? [ciclo(CICLO)], error: null })
  doble.lecturas.set('rrhh_eval_asignaciones', {
    data: opts.asignaciones ?? [asig(A(1), YO), asig(A(2), YO), asig(A(3), YO), asig(A(4), YO, { estado: 'en_curso', enviada_el: null })],
    error: null,
  })
  doble.lecturas.set('employees', {
    data: [persona(YO, 'Yo'), persona(OTRO_LIDER, 'Otro'), persona(LIDER_AISA, 'Aisa', { empresa_id: OTRA })],
    error: null,
  })
  doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
    data: [
      cp('q1', 'v1'),
      cp('q2', 'v2', { orden: 2, aplica_lider: false, aplica_equipo: true }),
      cp('q3', 'v3', { orden: 3, seccion_nombre: 'Comentarios', seccion_orden: 2 }),
    ],
    error: null,
  })
  doble.lecturas.set('rrhh_eval_pregunta_versiones', {
    data: [version('v1'), version('v2'), version('v3', { tipo: 'texto', permite_sin_info: false })], error: null,
  })
  doble.lecturas.set('rrhh_eval_respuestas', {
    data: opts.respuestas ?? [
      resp(A(1), 'q1', 2), resp(A(2), 'q1', 3), resp(A(3), 'q1', 4),
      resp(A(1), 'q3', null, { comentario: 'Escucha' }), resp(A(2), 'q3', null, { comentario: 'Apoya' }),
    ],
    error: null,
  })
}

/** Todas las claves de un objeto, a cualquier profundidad. */
function claves(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach(v => claves(v, out))
  else if (x !== null && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) { out.push(k); claves(v, out) }
  }
  return out
}

const rrhh = ambitoUna(EMP)

beforeEach(() => {
  doble.reiniciar()
  m.empresa = EMP
  m.yo = YO
})

describe('resultados-server', () => {
  it('con el ciclo abierto o en borrador no lee asignaciones lider ni respuestas y no devuelve conteos', async () => {
    for (const estado of ['abierto', 'borrador']) {
      doble.reiniciar()
      escenario({ ciclos: [ciclo(CICLO, { estado, cierre: '2099-12-31', cerrado_el: null })] })

      const mio = await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO)
      const deRrhh = await getResultadosDeLiderParaRrhh(rrhh, CICLO, YO)
      const lista = await getLideresDelCiclo(rrhh, CICLO)

      for (const r of [mio, deRrhh]) {
        expect(r).not.toBeNull()
        expect(r!.ciclo).toEqual({ id: CICLO, nombre: 'Ciclo 5151', estado })
        expect(r!.lider).toEqual({ id: YO, nombre: 'Yo Pérez' })
        expect(r!.resultado).toEqual({ disponible: false, mensaje: AVISO_CERRADO })
      }
      expect(lista).toEqual({ ciclo: { id: CICLO, nombre: 'Ciclo 5151', estado }, lideres: [] })
      expect(doble.de('rrhh_eval_asignaciones')).toEqual([])
      expect(doble.de('rrhh_eval_respuestas')).toEqual([])
      // Ningún número sale: ni conteos ni resultados.
      for (const r of [mio, deRrhh, lista]) {
        expect(JSON.stringify(r)).not.toMatch(/respondieron|enviadas|cantidad|promedio/)
      }
    }
  })

  it('con 2 enviadas devuelve solo el aviso y no lee respuestas', async () => {
    escenario({
      asignaciones: [asig(A(1), YO), asig(A(2), YO), asig(A(3), YO, { estado: 'en_curso', enviada_el: null })],
    })
    for (const r of [await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO), await getResultadosDeLiderParaRrhh(rrhh, CICLO, YO)]) {
      expect(r!.resultado).toEqual({ suficiente: false, mensaje: AVISO_POCAS })
    }
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])
  })

  it('con 3 enviadas devuelve resultados', async () => {
    escenario()
    const r = (await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO))!
    expect(r.ciclo).toEqual({ id: CICLO, nombre: 'Ciclo 5151', estado: 'cerrado' })
    expect(r.lider).toEqual({ id: YO, nombre: 'Yo Pérez' })
    const res = r.resultado as Extract<typeof r.resultado, { suficiente: true }>
    expect(res.suficiente).toBe(true)
    // Solo cuentan las enviadas (la cuarta está en curso).
    expect(res.respondieron).toBe(3)
    // Solo las preguntas con aplica_lider y con el texto del líder.
    expect(res.secciones.map(s => [s.seccion, s.promedio, s.preguntas.map(p => [p.preguntaId, p.texto])])).toEqual([
      ['Liderazgo', 3, [['q1', 'Mi líder v1']]],
      ['Comentarios', null, [['q3', 'Mi líder v3']]],
    ])
    expect(res.secciones[0]!.preguntas[0]!.respondieron).toBe(3)
    // Dos personas contestaron la pregunta de texto: menos de 3, así que sus comentarios se retienen.
    expect(res.secciones[1]!.preguntas[0]!.comentarios).toEqual([])
    expect(res.secciones[1]!.preguntas[0]!.comentariosOcultos).toBe(2)

    // Las asignaciones se pidieron con los cuatro filtros a la base, y las respuestas solo de las enviadas.
    const [l] = doble.de('rrhh_eval_asignaciones', 'select')
    expect(l!.filtros).toEqual(expect.arrayContaining([
      'eq:empresa_id=emp-mpl', 'eq:tipo=lider', `eq:ciclo_id=${CICLO}`, `eq:evaluado_id=${YO}`, 'eq:estado=enviada',
    ]))
    const [rs] = doble.de('rrhh_eval_respuestas', 'select')
    expect(rs!.filtros).toContain(`in:asignacion_id=[${A(1)}|${A(2)}|${A(3)}]`)

    const deRrhh = (await getResultadosDeLiderParaRrhh(rrhh, CICLO, YO))!
    expect((deRrhh.resultado as { respondieron: number }).respondieron).toBe(3)
  })

  it('la persona solo recibe resultados donde ella es el evaluado', async () => {
    // Otra persona: las asignaciones de otro líder (aunque la base las devolviera) no cuentan para ella.
    escenario({
      asignaciones: [asig(A(1), OTRO_LIDER), asig(A(2), OTRO_LIDER), asig(A(3), OTRO_LIDER), asig(A(4), YO)],
    })
    const r = (await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO))!
    expect(r.lider.id).toBe(YO)
    expect(r.resultado).toEqual({ suficiente: false, mensaje: AVISO_POCAS })
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])
    for (const l of doble.de('rrhh_eval_asignaciones', 'select')) expect(l.filtros).toContain(`eq:evaluado_id=${YO}`)

    // Otro ciclo de la misma tabla (la base lo devolvió pese al filtro): no cuenta.
    doble.reiniciar()
    escenario({ asignaciones: [asig(A(1), YO), asig(A(2), YO), asig(A(3), YO, { ciclo_id: CICLO_VIEJO })] })
    expect((await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO))!.resultado).toEqual({ suficiente: false, mensaje: AVISO_POCAS })

    // Un ciclo de otra empresa o inexistente: null, sin leer asignaciones ni respuestas.
    doble.reiniciar()
    escenario({ ciclos: [ciclo(CICLO), ciclo(CICLO_AISA, { empresa_id: OTRA })] })
    expect(await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO_AISA)).toBeNull()
    expect(await getResultadosDeMiLiderazgo('yo@mpl.hn', INEXISTENTE)).toBeNull()
    expect(await getResultadosDeMiLiderazgo('yo@mpl.hn', 'no-es-un-uuid')).toBeNull()
    expect(doble.de('rrhh_eval_asignaciones')).toEqual([])
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])

    // Sin fila en el padrón: null.
    m.yo = null
    expect(await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO)).toBeNull()

    // RRHH: ciclo fuera de su ámbito, líder inválido o fuera de la empresa del ciclo: null.
    m.yo = YO
    expect(await getResultadosDeLiderParaRrhh(rrhh, CICLO_AISA, YO)).toBeNull()
    expect(await getResultadosDeLiderParaRrhh(rrhh, CICLO, 'no-es-un-uuid')).toBeNull()
    expect(await getResultadosDeLiderParaRrhh(rrhh, CICLO, LIDER_AISA)).toBeNull()
    expect(await getLideresDelCiclo(rrhh, CICLO_AISA)).toBeNull()
    expect(await getLideresDelCiclo(rrhh, INEXISTENTE)).toBeNull()
    expect(doble.de('rrhh_eval_asignaciones')).toEqual([])
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])
  })

  it('cambio de líder: los resultados de cada líder usan solo sus propias asignaciones', async () => {
    const asignaciones = [
      asig(A(1), YO), asig(A(2), YO), asig(A(3), YO),
      asig(A(4), OTRO_LIDER), asig(A(5), OTRO_LIDER), asig(A(6), OTRO_LIDER),
    ]
    // La base aplica el filtro de evaluado_id; el doble no, así que se le da la respuesta ya filtrada.
    escenario({ asignaciones })
    doble.colas.set('rrhh_eval_asignaciones', [
      { data: asignaciones.filter(a => a.evaluado_id === YO), error: null },
      { data: asignaciones.filter(a => a.evaluado_id === OTRO_LIDER), error: null },
    ])
    doble.colas.set('rrhh_eval_respuestas', [
      { data: [resp(A(1), 'q1', 1), resp(A(2), 'q1', 1), resp(A(3), 'q1', 1)], error: null },
      { data: [resp(A(4), 'q1', 5), resp(A(5), 'q1', 5), resp(A(6), 'q1', 5)], error: null },
    ])
    const mio = (await getResultadosDeLiderParaRrhh(rrhh, CICLO, YO))!
    const otro = (await getResultadosDeLiderParaRrhh(rrhh, CICLO, OTRO_LIDER))!
    expect(mio.lider).toEqual({ id: YO, nombre: 'Yo Pérez' })
    expect(otro.lider).toEqual({ id: OTRO_LIDER, nombre: 'Otro Pérez' })
    expect((mio.resultado as { secciones: { promedio: number | null }[] }).secciones[0]!.promedio).toBe(1)
    expect((otro.resultado as { secciones: { promedio: number | null }[] }).secciones[0]!.promedio).toBe(5)
    const ids = doble.de('rrhh_eval_respuestas', 'select').map(l => l.filtros.find(f => f.startsWith('in:asignacion_id=')))
    expect(ids).toEqual([`in:asignacion_id=[${A(1)}|${A(2)}|${A(3)}]`, `in:asignacion_id=[${A(4)}|${A(5)}|${A(6)}]`])

    // Sin la cola: el filtro en memoria por evaluado_id separa igual.
    doble.reiniciar()
    escenario({ asignaciones })
    await getResultadosDeLiderParaRrhh(rrhh, CICLO, OTRO_LIDER)
    expect(doble.de('rrhh_eval_respuestas', 'select')[0]!.filtros).toContain(`in:asignacion_id=[${A(4)}|${A(5)}|${A(6)}]`)
  })

  it('cada ciclo se resuelve con la empresa de su fila en el ámbito consolidado', async () => {
    const consolidado = ambitoVarias([EMP, OTRA])
    escenario({
      ciclos: [ciclo(CICLO), ciclo(CICLO_AISA, { empresa_id: OTRA })],
      asignaciones: [
        asig(A(1), LIDER_AISA, { ciclo_id: CICLO_AISA, empresa_id: OTRA }),
        asig(A(2), LIDER_AISA, { ciclo_id: CICLO_AISA, empresa_id: OTRA }),
        asig(A(3), LIDER_AISA, { ciclo_id: CICLO_AISA, empresa_id: OTRA }),
      ],
      respuestas: [resp(A(1), 'q1', 4), resp(A(2), 'q1', 4), resp(A(3), 'q1', 4)],
    })
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', { data: [cp('q1', 'v1', { ciclo_id: CICLO_AISA, empresa_id: OTRA })], error: null })
    doble.lecturas.set('rrhh_eval_pregunta_versiones', { data: [version('v1', { empresa_id: OTRA })], error: null })

    const r = (await getResultadosDeLiderParaRrhh(consolidado, CICLO_AISA, LIDER_AISA))!
    expect(r.lider).toEqual({ id: LIDER_AISA, nombre: 'Aisa Pérez' })
    expect((r.resultado as { respondieron: number }).respondieron).toBe(3)
    // Toda lectura de esa vista va acotada a la empresa del ciclo, no al consolidado.
    for (const tabla of ['rrhh_eval_asignaciones', 'rrhh_eval_respuestas', 'employees', 'rrhh_eval_ciclo_preguntas']) {
      const lecturas = doble.de(tabla, 'select')
      expect(lecturas.length).toBeGreaterThan(0)
      for (const l of lecturas) expect(l.filtros).toContain(`eq:empresa_id=${OTRA}`)
    }
    // Un líder de la otra empresa no se resuelve en este ciclo.
    expect(await getResultadosDeLiderParaRrhh(consolidado, CICLO_AISA, YO)).toBeNull()

    doble.reiniciar()
    escenario({
      ciclos: [ciclo(CICLO), ciclo(CICLO_AISA, { empresa_id: OTRA })],
      asignaciones: [asig(A(1), LIDER_AISA, { ciclo_id: CICLO_AISA, empresa_id: OTRA })],
    })
    const lista = (await getLideresDelCiclo(consolidado, CICLO_AISA))!
    expect(lista.lideres).toEqual([{ id: LIDER_AISA, nombre: 'Aisa Pérez', conResultados: false }])
    for (const l of doble.de('rrhh_eval_asignaciones', 'select')) expect(l.filtros).toContain(`eq:empresa_id=${OTRA}`)
  })

  it('getLideresDelCiclo no devuelve conteos y marca conResultados con el mínimo', async () => {
    escenario({
      asignaciones: [
        asig(A(1), YO), asig(A(2), YO), asig(A(3), YO),
        asig(A(4), OTRO_LIDER), asig(A(5), OTRO_LIDER), asig(A(6), OTRO_LIDER, { estado: 'pendiente', enviada_el: null }),
        asig(A(7), YO, { ciclo_id: CICLO_VIEJO }),
      ],
    })
    const r = (await getLideresDelCiclo(rrhh, CICLO))!
    expect(r).toEqual({
      ciclo: { id: CICLO, nombre: 'Ciclo 5151', estado: 'cerrado' },
      lideres: [
        { id: OTRO_LIDER, nombre: 'Otro Pérez', conResultados: false },
        { id: YO, nombre: 'Yo Pérez', conResultados: true },
      ],
    })
    for (const l of r.lideres) expect(Object.keys(l).sort()).toEqual(['conResultados', 'id', 'nombre'])
    expect(doble.de('rrhh_eval_respuestas')).toEqual([])
    const lecturas = doble.de('rrhh_eval_asignaciones', 'select')
    expect(lecturas.length).toBeGreaterThan(0)
    for (const l of lecturas) {
      expect(l.filtros).toEqual(expect.arrayContaining(['eq:tipo=lider', `eq:ciclo_id=${CICLO}`]))
    }
  })
})

describe('anonimato de resultados-server', () => {
  async function recorrerTodo() {
    escenario({
      asignaciones: [asig(A(1), YO), asig(A(2), YO), asig(A(3), YO), asig(A(4), OTRO_LIDER)],
    })
    return [
      await getResultadosDeMiLiderazgo('yo@mpl.hn', CICLO),
      await getResultadosDeLiderParaRrhh(rrhh, CICLO, YO),
      await getResultadosDeLiderParaRrhh(rrhh, CICLO, OTRO_LIDER),
      await getLideresDelCiclo(rrhh, CICLO),
    ]
  }

  it('ningún select de asignaciones lider trae columnas de autoría', async () => {
    await recorrerTodo()
    const lecturas = doble.de('rrhh_eval_asignaciones')
    expect(lecturas.length).toBe(4)
    for (const l of lecturas) {
      expect(l.op).toBe('select')
      expect(l.columnas).toBe(COLS_LIDER)
      expect(l.filtros).toContain('eq:tipo=lider')
    }
  })

  it('ningún select de respuestas trae asignacion_id ni fechas', async () => {
    await recorrerTodo()
    const lecturas = doble.de('rrhh_eval_respuestas')
    expect(lecturas.length).toBe(2)
    for (const l of lecturas) {
      expect(l.op).toBe('select')
      expect(l.columnas).toBe(COLS_RESP)
    }
  })

  it('respaldo de código fuente: las lecturas de asignaciones lider y de respuestas no nombran columnas de autoría', () => {
    const fuente = readFileSync(new URL('./resultados-server.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    const prohibidas = ['evaluador_id', 'enviada_el', 'created_at', 'updated_at', 'email']
    // Las columnas de estas dos tablas solo salen de las dos constantes, y son exactamente estas.
    expect(fuente).toMatch(/const COLUMNAS_ASIGNACION_LIDER = 'id, evaluado_id, ciclo_id, estado'\n/)
    expect(fuente).toMatch(/const COLUMNAS_RESPUESTA_ANONIMA = 'ciclo_pregunta_id, valor, sin_info, comentario'\n/)
    const llamadas = [...fuente.matchAll(/\.tabla\(\s*['"](rrhh_eval_asignaciones|rrhh_eval_respuestas)['"]\s*,\s*([^)]*)\)/g)]
    expect(llamadas.map(x => [x[1], x[2]!.trim()])).toEqual([
      ['rrhh_eval_asignaciones', 'COLUMNAS_ASIGNACION_LIDER'],
      ['rrhh_eval_respuestas', 'COLUMNAS_RESPUESTA_ANONIMA'],
    ])
    // Y ningún select( ni cadena de columnas del archivo nombra columnas de autoría o de tiempo.
    expect(fuente).not.toMatch(/\.select\(/)
    expect(fuente).not.toMatch(/\.from\(/)
    const cadenas = [...fuente.matchAll(/'([^'\n]*)'/g)].map(x => x[1]!)
    for (const c of cadenas) for (const p of prohibidas) expect(c).not.toContain(p)
    // Las lecturas ya hechas de otras partes traen asignacion_id o evaluador_id: aquí no se usan.
    expect(fuente).not.toMatch(/leerRespuestasDeAsignacionesVerificadas|leerMisAsignacionesDelCiclo|leerRecibidasEnviadas|leerAutoDe|getAsignacionesDelCiclo/)
  })

  it('la salida completa no contiene campos de autoría ni de tiempo', async () => {
    const salidas = await recorrerTodo()
    const prohibidas = ['asignacion', 'evaluador', 'email', 'fecha', 'creada', 'enviada', 'created', 'updated', 'cierre', 'inicio', '_el']
    for (const s of salidas) {
      expect(s).not.toBeNull()
      const ks = claves(s)
      expect(ks.length).toBeGreaterThan(0)
      for (const k of ks) for (const p of prohibidas) expect(k.toLowerCase()).not.toContain(p)
      // Ni los valores de autoría que el doble sí devolvió.
      expect(JSON.stringify(s)).not.toMatch(/evaluador-|2026-06-01T10|@mpl\.hn/)
    }
  })
})
