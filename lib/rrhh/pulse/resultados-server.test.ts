import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { alcanceEquipo, alcancePropio, alcanceTodos, type Alcance } from '@/lib/rrhh/alcance'
import type { RrhhRole } from '@/lib/rrhh/permissions'
import type { ResultadoCorte } from './agregados'
import { doble } from './doble-supabase'
import type { ContextoResultados } from './resultados-server'
import { COLUMNAS_RESPUESTA, type RespuestaPulse } from './tipos'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})
vi.mock('@/lib/rrhh/catalogos', () => ({
  getDepartamentos: async () => [
    { id: 'dA', nombre: 'Operaciones', activo: true },
    { id: 'dB', nombre: 'Ventas', activo: true },
  ],
}))

const { getResultadosRonda, getContactos, marcarContactoAtendido } = await import('./resultados-server')

const EMP = 'emp-mpl'
const AMBITO = ambitoUna(EMP)
const RONDA = '11111111-1111-4111-8111-111111111111'
const OTRA = '22222222-2222-4222-8222-222222222222'
const HOY = '2026-11-20'
const MEZCLADA = '2026-11-01T00:00:00Z'
const PREGUNTAS = [
  { ronda_id: RONDA, orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
  { ronda_id: RONDA, orden: 2, texto: '¿Recomendarías MPL?', tipo: 'enps' },
  { ronda_id: RONDA, orden: 3, texto: '¿Qué cambiarías?', tipo: 'abierta' },
]
const RRHH: ContextoResultados = { ambito: AMBITO, alcance: alcanceTodos(), role: 'analista_rrhh', hoy: HOY, miEmployeeId: null }
const JEFA: ContextoResultados = {
  ambito: AMBITO, alcance: alcanceEquipo(['jefa', 'a1', 'a2']), role: 'jefatura', hoy: HOY, miEmployeeId: 'jefa',
}

type ExtraRonda = Record<string, unknown>
const ronda = (estado: string, extra: ExtraRonda = {}) => ({
  id: RONDA, nombre: 'Clima de octubre', estado, abre: '2026-10-01', cierra: '2026-10-31', empresa_id: EMP,
  departamento_id: null, sede: null, corte: 'departamento', creada_por: 'rrhh@mpl.hn',
  created_at: '2026-10-01T12:00:00Z', mezclada_el: estado === 'borrador' ? null : MEZCLADA, ...extra,
})
function personas(n: number, g: { dep?: string; sede?: string; jefe?: string; comentario?: string }) {
  const grupo = { departamento_id: g.dep ?? null, sede: g.sede ?? null, jefe_id: g.jefe ?? null }
  return Array.from({ length: n }, () => [
    { orden_pregunta: 1, tipo: 'escala' as const, valor: 4, texto: null, ...grupo },
    { orden_pregunta: 2, tipo: 'enps' as const, valor: 9, texto: null, ...grupo },
    ...(g.comentario ? [{ orden_pregunta: 3, tipo: 'abierta' as const, valor: null, texto: g.comentario, ...grupo }] : []),
  ]).flat()
}
/** Las filas como las devuelve la base: con la ronda y la empresa, que el servidor comprueba y descarta. */
const deLaBase = (rs: RespuestaPulse[], rondaId = RONDA, empresa = EMP) =>
  rs.map(r => ({ ...r, ronda_id: rondaId, empresa_id: empresa }))
const empleado = (id: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, departamento_id: 'dA', sede: 'TGU', status: 'active', jefe_id: null, ...extra,
})
function cargar(estado: string, respuestas: RespuestaPulse[], empleados: unknown[] = [], extra: ExtraRonda = {}) {
  doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda(estado, extra)], error: null })
  doble.lecturas.set('rrhh_pulse_ronda_preguntas', { data: PREGUNTAS, error: null })
  doble.lecturas.set('rrhh_pulse_respuestas', { data: deLaBase(respuestas), error: null })
  doble.lecturas.set('employees', { data: empleados, error: null })
}
const esOculto = (c: ResultadoCorte) => expect(Object.keys(c).sort()).toEqual(['clave', 'etiqueta', 'visible'])
const TABLAS_DE_DATOS = ['rrhh_pulse_respuestas', 'rrhh_pulse_participacion', 'rrhh_pulse_ronda_preguntas', 'employees']

beforeEach(() => doble.reiniciar())

describe('quién ve qué: una sola vista por persona', () => {
  it.each([
    ['colaborador', alcancePropio('a1')],
    ['colaborador', alcanceTodos()],
    ['auditor', alcanceTodos()],
    ['auditor', alcanceEquipo(['a1'])],
    ['jefatura', alcanceTodos()],
    ['jefatura', alcancePropio('jefa')],
  ] as [RrhhRole, Alcance][])('%s con alcance %o no recibe nada y no se consulta nada', async (role, alcance) => {
    cargar('cerrada', personas(10, { jefe: 'a1' }))
    expect(await getResultadosRonda({ ...RRHH, role, alcance }, RONDA)).toBeNull()
    expect(doble.anotaciones).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it.each([
    ['admin_rrhh', alcanceTodos()],
    ['analista_rrhh', alcanceTodos()],
    ['admin_rrhh', alcanceEquipo(['jefa', 'a1', 'a2'])],
    ['analista_rrhh', alcanceEquipo(['jefa', 'a1', 'a2'])],
    ['admin_rrhh', alcancePropio('jefa')],
  ] as [RrhhRole, Alcance][])('%s (alcance %o) recibe SOLO la vista de empresa, nunca la de equipo', async (role, alcance) => {
    cargar('cerrada', personas(6, { dep: 'dA', jefe: 'jefa' }))
    const v = await getResultadosRonda({ ...RRHH, role, alcance }, RONDA)
    expect(v?.tipo).toBe('empresa')
    expect(JSON.stringify(v)).not.toMatch(/"equipo"|Tu equipo/)
    // La consulta de empresa no se acota por equipo: no hay una segunda vista armada por debajo.
    for (const r of doble.de('rrhh_pulse_respuestas')) expect(r.filtros.join()).not.toContain('jefe_id')
  })

  it('una jefatura sin vínculo con el padrón no recibe nada y no se consulta nada', async () => {
    cargar('cerrada', personas(10, { jefe: 'jefa' }))
    expect(await getResultadosRonda({ ...JEFA, miEmployeeId: null }, RONDA)).toBeNull()
    expect(doble.anotaciones).toEqual([])
  })

  it('la jefatura (alcance equipo) recibe SOLO la vista de equipo', async () => {
    cargar('cerrada', personas(6, { dep: 'dA', jefe: 'jefa' }))
    const v = await getResultadosRonda(JEFA, RONDA)
    expect(v?.tipo).toBe('equipo')
  })

  it('un id que no es uuid no consulta nada', async () => {
    expect(await getResultadosRonda(RRHH, 'abc')).toBeNull()
    expect(doble.anotaciones).toEqual([])
  })

  it('un borrador no tiene resultados', async () => {
    cargar('borrador', personas(10, {}))
    expect(await getResultadosRonda(RRHH, RONDA)).toBeNull()
    expect(doble.de('rrhh_pulse_respuestas')).toEqual([])
  })

  it('una ronda que no existe es null', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [], error: null })
    expect(await getResultadosRonda(RRHH, RONDA)).toBeNull()
    for (const t of TABLAS_DE_DATOS) expect(doble.de(t)).toEqual([])
  })

  it.each([RRHH, JEFA])('una ronda de otra empresa que trajera la consulta es null (doble cerrojo)', async ctx => {
    cargar('cerrada', personas(10, { dep: 'dA', jefe: 'jefa' }), [], { empresa_id: 'emp-aisa' })
    expect(await getResultadosRonda(ctx, RONDA)).toBeNull()
    for (const t of TABLAS_DE_DATOS) expect(doble.de(t)).toEqual([])
    expect(doble.rpcs).toEqual([])
  })

  it('una ronda con otro id que trajera la consulta es null', async () => {
    cargar('cerrada', personas(10, {}), [], { id: OTRA })
    expect(await getResultadosRonda(RRHH, RONDA)).toBeNull()
    expect(doble.de('rrhh_pulse_respuestas')).toEqual([])
  })
})

describe('solo después de terminar Y mezclar', () => {
  it('ya mezclada: hay cifras y no se vuelve a mezclar', async () => {
    cargar('cerrada', personas(6, { dep: 'dA' }))
    const v = await getResultadosRonda(RRHH, RONDA)
    expect(v).toMatchObject({ tipo: 'empresa', terminada: true, preparando: false })
    expect(v?.tipo === 'empresa' && v.resultados?.total.visible).toBe(true)
    expect(doble.rpcs).toEqual([])
  })

  it('terminada sin mezclar: se mezcla, se vuelve a leer y recién ahí hay cifras', async () => {
    cargar('cerrada', personas(6, { dep: 'dA' }))
    doble.colas.set('rrhh_pulse_rondas', [
      { data: [ronda('cerrada', { mezclada_el: null })], error: null }, // la lectura de resultados
      { data: [ronda('cerrada', { mezclada_el: null })], error: null }, // la de mezclarSiTerminada
    ])
    const v = await getResultadosRonda(RRHH, RONDA)
    expect(doble.rpcs).toEqual([{ nombre: 'rrhh_pulse_mezclar', params: { p_ronda: RONDA } }])
    expect(doble.de('rrhh_pulse_rondas', 'select')).toHaveLength(3)
    expect(v).toMatchObject({ tipo: 'empresa', terminada: true, preparando: false })
    expect(v?.tipo === 'empresa' && v.resultados?.total.visible).toBe(true)
  })

  it.each([RRHH, JEFA])('si la mezcla falla, ninguna cifra: "se están preparando" (falla cerrado)', async ctx => {
    cargar('cerrada', personas(10, { dep: 'dA', jefe: 'jefa' }), [], { mezclada_el: null })
    doble.rpcRespuesta = { data: null, error: { message: 'deadlock detected' } }
    const espias = (['log', 'info', 'warn', 'error', 'debug'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}))
    try {
      const v = await getResultadosRonda(ctx, RONDA)
      expect(v).toMatchObject({ terminada: true, preparando: true })
      expect(v?.tipo === 'empresa' ? v.resultados : v?.resultado).toBeNull()
      expect(doble.de('rrhh_pulse_respuestas')).toEqual([])
      expect(JSON.stringify(espias.flatMap(e => e.mock.calls))).not.toContain(RONDA)
    } finally {
      espias.forEach(e => e.mockRestore())
    }
  })

  it('si la mezcla "funcionó" pero la ronda sigue sin mezclar al releerla, tampoco hay cifras', async () => {
    cargar('cerrada', personas(10, { dep: 'dA' }), [], { mezclada_el: null })
    const v = await getResultadosRonda(RRHH, RONDA)
    expect(doble.rpcs).toHaveLength(1)
    expect(v).toMatchObject({ tipo: 'empresa', terminada: true, preparando: true, resultados: null })
    expect(doble.de('rrhh_pulse_respuestas')).toEqual([])
  })

  it('una abierta cuyo cierre ya pasó cuenta como terminada y se mezcla', async () => {
    cargar('abierta', personas(6, { dep: 'dA' }))
    doble.colas.set('rrhh_pulse_rondas', [
      { data: [ronda('abierta', { mezclada_el: null })], error: null },
      { data: [ronda('abierta', { mezclada_el: null })], error: null },
    ])
    const v = await getResultadosRonda(RRHH, RONDA)
    expect(doble.rpcs).toHaveLength(1)
    expect(v?.tipo === 'empresa' && v.resultados).not.toBeNull()
  })
})

describe('RRHH', () => {
  it('mientras la ronda está abierta no hay cifras, solo cuántos respondieron', async () => {
    cargar('abierta', personas(10, {}), [], { cierra: '2026-12-31', mezclada_el: null })
    doble.lecturas.set('rrhh_pulse_participacion', {
      data: [{ ronda_id: RONDA }, { ronda_id: RONDA }, { ronda_id: RONDA }], error: null,
    })
    const v = await getResultadosRonda(RRHH, RONDA)
    expect(v).toEqual({
      tipo: 'empresa', ronda: expect.any(Object), terminada: false, preparando: false, participaciones: 3, resultados: null,
    })
    expect(doble.de('rrhh_pulse_respuestas')).toEqual([])
    expect(doble.de('employees')).toEqual([])
    expect(doble.rpcs).toEqual([])
    // Se cuenta en la base (head), sin traer filas: max_rows no recorta la cifra.
    const [p] = doble.de('rrhh_pulse_participacion')
    expect(p!.opciones).toEqual({ count: 'exact', head: true })
    expect(p!.filtros).toContain(`eq:ronda_id=${RONDA}`)
  })

  it('la participación de más de 1000 personas se cuenta entera', async () => {
    cargar('abierta', [], [], { cierra: '2026-12-31', mezclada_el: null })
    doble.lecturas.set('rrhh_pulse_participacion', { data: Array.from({ length: 1500 }, () => ({ ronda_id: RONDA })), error: null })
    expect(await getResultadosRonda(RRHH, RONDA)).toMatchObject({ participaciones: 1500 })
  })

  it('lee con el ámbito de empresa y solo las columnas sin persona, sin hora y sin id', async () => {
    cargar('cerrada', personas(6, { dep: 'dA' }))
    await getResultadosRonda(RRHH, RONDA)
    expect(doble.de('rrhh_pulse_rondas')[0]!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, `eq:id=${RONDA}`]))
    const [respuestas] = doble.de('rrhh_pulse_respuestas').filter(l => !l.opciones?.head)
    expect(respuestas!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, `eq:ronda_id=${RONDA}`]))
    const columnas = respuestas!.columnas.split(',')
    for (const c of COLUMNAS_RESPUESTA.split(',')) expect(columnas).toContain(c)
    for (const c of ['id', 'fecha', 'employee_id', 'created_at', '*']) expect(columnas).not.toContain(c)
    expect(doble.de('employees')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('las respuestas de otra ronda u otra empresa que trajera la consulta no cuentan (doble cerrojo)', async () => {
    cargar('cerrada', [])
    doble.lecturas.set('rrhh_pulse_respuestas', {
      data: [
        ...deLaBase(personas(4, { dep: 'dA' })),
        ...deLaBase(personas(10, { dep: 'dA' }), OTRA),
        ...deLaBase(personas(10, { dep: 'dA' }), RONDA, 'emp-aisa'),
      ],
      error: null,
    })
    const v = await getResultadosRonda(RRHH, RONDA)
    if (v?.tipo !== 'empresa' || !v.resultados) throw new Error('se esperaban resultados de empresa')
    esOculto(v.resultados.total)
  })

  it('cortes con supresión complementaria: un departamento de 2 obliga a ocultar el otro', async () => {
    cargar('cerrada', [...personas(6, { dep: 'dA' }), ...personas(2, { dep: 'dB' })])
    const v = await getResultadosRonda(RRHH, RONDA)
    if (v?.tipo !== 'empresa' || !v.resultados) throw new Error('se esperaban resultados de empresa')
    expect(v.resultados.total).toMatchObject({ visible: true, respuestas: 8 })
    // Los dos ocultos van juntos, sin nombre: ni "Ventas" ni cuántos son.
    expect(v.resultados.cortes).toEqual([{ clave: 'otros', etiqueta: 'Otros grupos (menores al mínimo)', visible: false }])
    expect(JSON.stringify(v)).not.toMatch(/Ventas|Operaciones/)
  })

  it('corte por departamento: solo ese nivel, sin ningún dato de sede', async () => {
    cargar('cerrada', [...personas(6, { dep: 'dA', sede: 'SPS' }), ...personas(6, { dep: 'dB', sede: 'CHL' })])
    const v = await getResultadosRonda(RRHH, RONDA)
    if (v?.tipo !== 'empresa' || !v.resultados) throw new Error('se esperaban resultados de empresa')
    expect(v.resultados.corte).toBe('departamento')
    expect(v.resultados.cortes.map(c => c.etiqueta)).toEqual(['Operaciones', 'Ventas'])
    const json = JSON.stringify(v)
    for (const s of ['SPS', 'CHL', 'porSede', 'Sin sede']) expect(json).not.toContain(s)
  })

  it('corte por sede: solo ese nivel, sin ningún dato de departamento, y no se leen los departamentos', async () => {
    cargar('cerrada', [...personas(6, { dep: 'dA', sede: 'SPS' }), ...personas(6, { dep: 'dB', sede: 'chl ' })],
      [...Array.from({ length: 8 }, (_, i) => empleado(`s${i}`, { sede: 'SPS' })), empleado('c1', { sede: 'CHL' })],
      { corte: 'sede' })
    const v = await getResultadosRonda(RRHH, RONDA)
    if (v?.tipo !== 'empresa' || !v.resultados) throw new Error('se esperaban resultados de empresa')
    expect(v.resultados.corte).toBe('sede')
    expect(v.resultados.cortes.map(c => c.etiqueta)).toEqual(['CHL', 'SPS'])
    expect(v.resultados.cortes.find(c => c.clave === 'SPS')).toMatchObject({ visible: true, elegibles: 8, tasa: 75 })
    const json = JSON.stringify(v)
    for (const s of ['Operaciones', 'Ventas', 'dA', 'dB', 'porDepartamento', 'Sin departamento']) expect(json).not.toContain(s)
  })

  it('la tasa usa el padrón activo de hoy en el destino', async () => {
    const padron = [
      ...Array.from({ length: 10 }, (_, i) => empleado(`e${i}`)),
      empleado('baja', { status: 'inactive' }),
      empleado('aisa', { empresa_id: 'emp-aisa' }),
    ]
    cargar('cerrada', personas(8, { dep: 'dA', sede: 'TGU' }), padron)
    const v = await getResultadosRonda(RRHH, RONDA)
    if (v?.tipo !== 'empresa' || !v.resultados) throw new Error('se esperaban resultados de empresa')
    expect(v.resultados.total).toMatchObject({ visible: true, respuestas: 8, elegibles: 10, tasa: 80 })
    expect(v.resultados.cortes[0]).toMatchObject({ clave: 'dA', visible: true, elegibles: 10, tasa: 80 })
  })

  it('una ronda con destino cuenta solo el padrón de ese destino', async () => {
    const padron = [
      ...Array.from({ length: 6 }, (_, i) => empleado(`e${i}`, { departamento_id: 'dA' })),
      ...Array.from({ length: 4 }, (_, i) => empleado(`f${i}`, { departamento_id: 'dB' })),
    ]
    cargar('cerrada', personas(6, { dep: 'dA' }), padron, { departamento_id: 'dA' })
    const v = await getResultadosRonda(RRHH, RONDA)
    if (v?.tipo !== 'empresa' || !v.resultados) throw new Error('se esperaban resultados de empresa')
    expect(v.resultados.total).toMatchObject({ elegibles: 6, tasa: 100 })
  })

  it('nunca toca los contactos, y de la participación solo cuenta', async () => {
    cargar('cerrada', personas(6, {}))
    await getResultadosRonda(RRHH, RONDA)
    expect(doble.de('rrhh_pulse_contactos')).toEqual([])
    for (const p of doble.de('rrhh_pulse_participacion')) expect(p.columnas).toBe('ronda_id')
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('a la pantalla no viajan filas, ids de personas, jefaturas, la empresa ni quién creó la ronda', async () => {
    cargar('cerrada', personas(6, { dep: 'dA', jefe: 'jefe-secreto', comentario: 'Más café' }),
      [empleado('persona-secreta')])
    const v = await getResultadosRonda(RRHH, RONDA)
    expect(Object.keys(v!.ronda).sort()).toEqual(['abre', 'cierra', 'estado', 'id', 'nombre'])
    const json = JSON.stringify(v)
    for (const s of ['jefe-secreto', 'persona-secreta', 'jefe_id', 'orden_pregunta', 'empresa_id', EMP, 'rrhh@mpl.hn', MEZCLADA]) {
      expect(json).not.toContain(s)
    }
    expect(json).toContain('Más café')
  })

  it('un error de lectura de las respuestas lanza: no se devuelven cifras a medias', async () => {
    cargar('cerrada', personas(6, {}))
    doble.lecturas.set('rrhh_pulse_respuestas', { data: null, error: { message: 'boom' } })
    await expect(getResultadosRonda(RRHH, RONDA)).rejects.toThrow()
  })
})

describe('las respuestas se leen enteras, por páginas', () => {
  // 1150 personas × 2 preguntas = 2300 filas: tres páginas de 1000, 1000 y 300.
  const MUCHAS = () => personas(1150, { dep: 'dA' })

  it('2300 filas se leen completas en 3 páginas, cada una con el ámbito, la ronda y un orden estable', async () => {
    cargar('cerrada', MUCHAS())
    const v = await getResultadosRonda(RRHH, RONDA)
    if (v?.tipo !== 'empresa' || !v.resultados) throw new Error('se esperaban resultados de empresa')
    expect(v.resultados.total).toMatchObject({ visible: true, respuestas: 1150 })
    const lecturas = doble.de('rrhh_pulse_respuestas')
    const conteo = lecturas.filter(l => l.opciones?.head)
    const paginas = lecturas.filter(l => !l.opciones?.head)
    expect(conteo).toHaveLength(1)
    expect(conteo[0]!.opciones).toEqual({ count: 'exact', head: true })
    expect(paginas.map(p => p.filtros.find(f => f.startsWith('range:')))).toEqual([
      'range:0-999', 'range:1000-1999', 'range:2000-2999',
    ])
    for (const l of lecturas) {
      expect(l.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, `eq:ronda_id=${RONDA}`]))
    }
    for (const p of paginas) expect(p.filtros).toContain('order:id')
  })

  it('si el conteo no coincide con lo leído, lanza: ninguna cifra a medias', async () => {
    cargar('cerrada', MUCHAS())
    // El conteo (primera lectura) dice una fila más de las que traen las páginas.
    doble.colas.set('rrhh_pulse_respuestas', [{ data: deLaBase(personas(1151, { dep: 'dA' })).slice(0, 2301), error: null }])
    await expect(getResultadosRonda(RRHH, RONDA)).rejects.toThrow(/incompleta/)
  })

  it('la jefatura también pagina, con el ámbito y la ronda en cada página', async () => {
    cargar('cerrada', personas(1150, { jefe: 'jefa' }))
    const v = await getResultadosRonda(JEFA, RONDA)
    expect(v?.tipo === 'equipo' && v.resultado?.equipo).toMatchObject({ visible: true, respuestas: 1150 })
    for (const l of doble.de('rrhh_pulse_respuestas')) {
      expect(l.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, `eq:ronda_id=${RONDA}`]))
    }
  })
})

describe('jefatura', () => {
  it('solo cuenta las respuestas de su equipo: con 4 propias y 10 ajenas no ve nada', async () => {
    cargar('cerrada', [...personas(4, { jefe: 'jefa' }), ...personas(10, { jefe: 'otro' })])
    const v = await getResultadosRonda(JEFA, RONDA)
    if (v?.tipo !== 'equipo' || !v.resultado) throw new Error('se esperaba el resultado del equipo')
    esOculto(v.resultado.equipo)
    expect(v.resultado.comentarios).toEqual([])
    // Se lee la ronda entera (con ámbito): hace falta para saber qué ve RRHH y no dejar restar.
    for (const l of doble.de('rrhh_pulse_respuestas')) {
      expect(l.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, `eq:ronda_id=${RONDA}`]))
      expect(l.filtros.join()).not.toContain('jefe_id')
    }
  })

  it('si su equipo se puede restar de un corte que ve RRHH, no ve nada (Ventas 8, equipo 6)', async () => {
    cargar('cerrada', [
      ...personas(9, { dep: 'dA', jefe: 'otro' }),
      ...personas(6, { dep: 'dB', jefe: 'jefa', comentario: 'Del equipo' }),
      ...personas(2, { dep: 'dB', jefe: 'otro', comentario: 'De afuera' }),
    ])
    const rrhh = await getResultadosRonda(RRHH, RONDA)
    expect(rrhh?.tipo === 'empresa' && rrhh.resultados?.cortes.find(c => c.etiqueta === 'Ventas')).toMatchObject({ visible: true, respuestas: 8 })
    doble.reiniciar()
    cargar('cerrada', [
      ...personas(9, { dep: 'dA', jefe: 'otro' }),
      ...personas(6, { dep: 'dB', jefe: 'jefa', comentario: 'Del equipo' }),
      ...personas(2, { dep: 'dB', jefe: 'otro', comentario: 'De afuera' }),
    ])
    const v = await getResultadosRonda(JEFA, RONDA)
    if (v?.tipo !== 'equipo' || !v.resultado) throw new Error('se esperaba el resultado del equipo')
    esOculto(v.resultado.equipo)
    expect(v.resultado.comentarios).toEqual([])
  })

  it('su equipo son sus reportes DIRECTOS al responder: las de sus subjefaturas no cuentan', async () => {
    cargar('cerrada', [...personas(4, { jefe: 'jefa' }), ...personas(3, { jefe: 'a1' }), ...personas(10, { jefe: 'otro' })])
    const v = await getResultadosRonda(JEFA, RONDA)
    if (v?.tipo !== 'equipo' || !v.resultado) throw new Error('se esperaba el resultado del equipo')
    esOculto(v.resultado.equipo)
  })

  it('con 5 reportes directos se ve, y las respuestas de otra jefatura nunca entran', async () => {
    cargar('cerrada', [...personas(5, { jefe: 'jefa', comentario: 'Propio' }), ...personas(10, { jefe: 'otro', comentario: 'Ajeno' })])
    const v = await getResultadosRonda(JEFA, RONDA)
    if (v?.tipo !== 'equipo' || !v.resultado) throw new Error('se esperaba el resultado del equipo')
    expect(v.resultado.equipo).toMatchObject({ visible: true, respuestas: 5 })
    expect(JSON.stringify(v)).not.toContain('Ajeno')
  })

  it('mover gente dentro o fuera de su cadena de mando HOY no cambia el resultado', async () => {
    const respuestas = [...personas(5, { jefe: 'jefa' }), ...personas(3, { jefe: 'a1' }), ...personas(4, { jefe: 'a2' })]
    const salidas = []
    for (const alcance of [
      alcanceEquipo(['jefa', 'a1', 'a2']), alcanceEquipo(['jefa', 'a1']), alcanceEquipo(['jefa']),
      alcanceEquipo(['jefa', 'a1', 'a2', 'nuevo-sub']),
    ]) {
      doble.reiniciar()
      cargar('cerrada', respuestas)
      salidas.push(JSON.stringify(await getResultadosRonda({ ...JEFA, alcance }, RONDA)))
    }
    expect(new Set(salidas).size).toBe(1)
    expect(JSON.parse(salidas[0]!).resultado.equipo).toMatchObject({ visible: true, respuestas: 5 })
  })

  it('el padrón del equipo son sus reportes directos de hoy, en su empresa', async () => {
    cargar('cerrada', personas(5, { jefe: 'jefa' }), [
      empleado('a1', { jefe_id: 'jefa' }), empleado('a2', { jefe_id: 'jefa' }),
      empleado('nieto', { jefe_id: 'a1' }), // reporte de una subjefatura: no es directo, no cuenta aunque llegue
    ])
    const v = await getResultadosRonda(JEFA, RONDA)
    expect(doble.de('employees')[0]!.filtros).toEqual(expect.arrayContaining(['eq:jefe_id=jefa', `eq:empresa_id=${EMP}`]))
    expect(v?.tipo === 'equipo' && v.resultado?.equipo).toMatchObject({ elegibles: 2 })
  })

  it('mientras la ronda está abierta, nada: ni cifras ni participación', async () => {
    cargar('abierta', personas(10, { jefe: 'jefa' }), [], { cierra: '2026-12-31', mezclada_el: null })
    expect(await getResultadosRonda(JEFA, RONDA)).toEqual({
      tipo: 'equipo', ronda: expect.any(Object), terminada: false, preparando: false, resultado: null,
    })
    for (const t of ['rrhh_pulse_respuestas', 'rrhh_pulse_participacion', 'employees']) expect(doble.de(t)).toEqual([])
  })

  it('nunca recibe cortes por departamento ni por sede, ni la participación', async () => {
    cargar('cerrada', personas(6, { jefe: 'jefa', dep: 'dA', sede: 'TGU' }))
    const v = await getResultadosRonda(JEFA, RONDA)
    expect(JSON.stringify(v)).not.toMatch(/cortes|porDepartamento|porSede|participaciones|Operaciones|TGU/)
    expect(doble.de('rrhh_pulse_participacion')).toEqual([])
    expect(doble.de('rrhh_pulse_contactos')).toEqual([])
  })
})

describe('contactos', () => {
  const CONTACTOS = [
    { id: 'c1', ronda_id: RONDA, employee_id: 'a1', mensaje: 'Quiero hablar', estado: 'nuevo', created_at: '2026-10-10T20:00:00Z', atendido_por: '' },
    { id: 'c9', ronda_id: 'ronda-ajena', employee_id: 'x9', mensaje: 'De otra empresa', estado: 'nuevo', created_at: '2026-10-10T20:00:00Z', atendido_por: '' },
  ]

  it.each(['jefatura', 'colaborador', 'auditor'] as RrhhRole[])('%s no recibe ninguno y no se consulta nada', async role => {
    expect(await getContactos({ ambito: AMBITO, role })).toEqual([])
    expect(doble.anotaciones).toEqual([])
  })

  it('RRHH ve nombre, ronda y mensaje de su empresa, y nada de las respuestas', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', {
      data: [{ id: RONDA, nombre: 'Clima de octubre', empresa_id: EMP }, { id: 'ronda-ajena', nombre: 'Ajena', empresa_id: 'emp-aisa' }],
      error: null,
    })
    doble.lecturas.set('rrhh_pulse_contactos', { data: CONTACTOS, error: null })
    doble.lecturas.set('employees', { data: [{ id: 'a1', first_name: 'Ana', last_name: 'Pérez' }], error: null })
    const r = await getContactos({ ambito: AMBITO, role: 'admin_rrhh' })
    expect(r).toEqual([{
      id: 'c1', ronda: 'Clima de octubre', persona: 'Ana Pérez', mensaje: 'Quiero hablar', estado: 'nuevo',
      creado: '2026-10-10', atendidoPor: '',
    }])
    for (const t of ['rrhh_pulse_respuestas', 'rrhh_pulse_participacion']) expect(doble.de(t)).toEqual([])
    expect(doble.de('rrhh_pulse_rondas')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(doble.de('rrhh_pulse_contactos')[0]!.filtros).toContain(`in:ronda_id=[${RONDA}]`)
    expect(doble.de('employees')[0]!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, 'in:id=[a1]']))
  })

  it('una solicitud cuya persona no está en el ámbito se descarta', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [{ id: RONDA, nombre: 'Clima de octubre', empresa_id: EMP }], error: null })
    doble.lecturas.set('rrhh_pulse_contactos', {
      data: [CONTACTOS[0], { ...CONTACTOS[0], id: 'c2', employee_id: 'trasladada', mensaje: 'Fuera del ámbito' }],
      error: null,
    })
    // La lectura de employees (con ámbito) solo trae a a1: 'trasladada' ya no es de esta empresa.
    doble.lecturas.set('employees', { data: [{ id: 'a1', first_name: 'Ana', last_name: 'Pérez' }], error: null })
    const r = await getContactos({ ambito: AMBITO, role: 'admin_rrhh' })
    expect(r.map(c => c.id)).toEqual(['c1'])
    expect(JSON.stringify(r)).not.toContain('Fuera del ámbito')
  })

  it('sin rondas en el ámbito no se consulta la bandeja', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [], error: null })
    expect(await getContactos({ ambito: AMBITO, role: 'admin_rrhh' })).toEqual([])
    expect(doble.de('rrhh_pulse_contactos')).toEqual([])
  })

  it('marcar atendida una solicitud de otra empresa no escribe', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: [{ id: 'c9', ronda_id: 'ronda-ajena', estado: 'nuevo' }], error: null })
    doble.lecturas.set('rrhh_pulse_rondas', { data: [], error: null })
    // El mismo mensaje que una inexistente: no se confirma que exista en otra empresa.
    expect(await marcarContactoAtendido(AMBITO, 'c9', 'rrhh@mpl.hn')).toBe('Esa solicitud no existe')
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('aunque la consulta de la ronda trajera una de otra empresa, no escribe (doble cerrojo)', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: [{ id: 'c9', ronda_id: 'ronda-ajena', estado: 'nuevo' }], error: null })
    doble.lecturas.set('rrhh_pulse_rondas', { data: [{ id: 'ronda-ajena', empresa_id: 'emp-aisa' }], error: null })
    expect(await marcarContactoAtendido(AMBITO, 'c9', 'rrhh@mpl.hn')).toBe('Esa solicitud no existe')
    expect(doble.escriturasHechas()).toEqual([])
    expect(doble.de('rrhh_pulse_rondas')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('una solicitud que no existe no escribe', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: [], error: null })
    expect(await marcarContactoAtendido(AMBITO, 'c1', 'rrhh@mpl.hn')).toBe('Esa solicitud no existe')
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('marcar atendida deja quién la atendió, acotado por id, ronda y estado', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: [{ id: 'c1', ronda_id: RONDA, estado: 'nuevo' }], error: null })
    doble.lecturas.set('rrhh_pulse_rondas', { data: [{ id: RONDA, empresa_id: EMP }], error: null })
    expect(await marcarContactoAtendido(AMBITO, 'c1', 'rrhh@mpl.hn')).toBeNull()
    const [cambio] = doble.de('rrhh_pulse_contactos', 'update')
    expect(cambio!.payload).toEqual({ estado: 'atendido', atendido_por: 'rrhh@mpl.hn' })
    expect(cambio!.filtros).toEqual(expect.arrayContaining(['eq:id=c1', `eq:ronda_id=${RONDA}`, 'eq:estado=nuevo']))
    expect(doble.de('rrhh_pulse_respuestas')).toEqual([])
  })

  it('una ya atendida no se vuelve a escribir', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: [{ id: 'c1', ronda_id: RONDA, estado: 'atendido' }], error: null })
    doble.lecturas.set('rrhh_pulse_rondas', { data: [{ id: RONDA, empresa_id: EMP }], error: null })
    expect(await marcarContactoAtendido(AMBITO, 'c1', 'rrhh@mpl.hn')).toBeNull()
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('un error de la base no llega a la pantalla ni a la consola con datos', async () => {
    doble.lecturas.set('rrhh_pulse_contactos', { data: null, error: { message: 'boom interno' } })
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const r = await marcarContactoAtendido(AMBITO, 'c1', 'rrhh@mpl.hn')
      expect(r).not.toContain('boom')
      expect(JSON.stringify(espia.mock.calls)).not.toMatch(/c1|rrhh@mpl\.hn/)
    } finally {
      espia.mockRestore()
    }
  })
})
