import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { doble } from '../pulse/doble-supabase'

const m = vi.hoisted(() => ({
  empresa: 'emp-mpl' as string | null,
  yo: 'yo' as string | null,
  email: 'yo@mpl.hn',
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
  requireRrhhPerms: async () => ({ email: m.email }),
}))
vi.mock('@/lib/fechas', async () => {
  const real = await vi.importActual<typeof import('@/lib/fechas')>('@/lib/fechas')
  return { ...real, fechaEnHonduras: () => m.hoy }
})
vi.mock('next/cache', () => ({ revalidatePath: m.revalidar }))

const { guardarNotasJefatura, firmarEvaluacionRecibida } = await import('./recibida-actions')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'
const CICLO = '51515151-5151-4515-8515-515151515151'
const AUTO = '61616161-6161-4616-8616-616161616161'
const EQ = '62626262-6262-4626-8626-626262626262' // el líder `yo` evalúa a `colab`
const RECIBIDA = '63636363-6363-4636-8636-636363636363' // `jefe` evalúa a `yo`
const ANTERIOR = '64646464-6464-4646-8646-646464646464' // otro líder evaluó antes a `yo`
const LID = '65656565-6565-4656-8656-656565656565' // `yo` evalúa a su líder
const INEXISTENTE = '66666666-6666-4666-8666-666666666666'

const ciclo = (extra: Record<string, unknown> = {}) => ({
  id: CICLO, empresa_id: EMP, nombre: 'Evaluación 2026', inicio: '2026-01-01', cierre: '2099-12-31',
  estado: 'abierto', abierto_el: '2026-01-02T00:00:00Z', cerrado_el: null, created_at: '2026-01-01T00:00:00Z', ...extra,
})
const asig = (id: string, tipo: string, evaluador_id: string, evaluado_id: string, extra: Record<string, unknown> = {}) => ({
  id, ciclo_id: CICLO, empresa_id: EMP, tipo, estado: 'enviada', enviada_el: '2026-06-01T10:00:00Z',
  evaluador_id, evaluado_id, comentario_jefatura: '', plan_accion: '', firmada_el: null, comentario_colaborador: '', ...extra,
})

function escenario(opts: { asignaciones?: Record<string, unknown>[]; ciclo?: Record<string, unknown> } = {}) {
  doble.lecturas.set('rrhh_eval_ciclos', { data: [ciclo(opts.ciclo)], error: null })
  doble.lecturas.set('rrhh_eval_asignaciones', {
    data: opts.asignaciones ?? [
      asig(AUTO, 'auto', 'yo', 'yo'),
      asig(EQ, 'equipo', 'yo', 'colab', { estado: 'en_curso', enviada_el: null }),
      asig(RECIBIDA, 'equipo', 'jefe', 'yo'),
      asig(LID, 'lider', 'yo', 'jefe'),
    ],
    error: null,
  })
  doble.lecturas.set('employees', {
    data: [
      { id: 'yo', first_name: 'Yo', last_name: 'Pérez', puesto_id: null, empresa_id: EMP },
      { id: 'colab', first_name: 'Colab', last_name: 'Pérez', puesto_id: null, empresa_id: EMP },
      { id: 'jefe', first_name: 'Jefa', last_name: 'Pérez', puesto_id: null, empresa_id: EMP },
    ],
    error: null,
  })
  doble.lecturas.set('rrhh_eval_ciclo_preguntas', { data: [], error: null })
  doble.lecturas.set('rrhh_eval_pregunta_versiones', { data: [], error: null })
  doble.lecturas.set('rrhh_eval_respuestas', { data: [], error: null })
}

const escrituras = () => doble.escriturasHechas()
const error = (r: object) => (r as { error: string }).error

beforeEach(() => {
  doble.reiniciar()
  m.empresa = EMP
  m.yo = 'yo'
  m.email = 'yo@mpl.hn'
  m.hoy = '2026-12-11'
  m.revalidar.mockReset()
})

describe('guardarNotasJefatura', () => {
  it('guardarNotasJefatura rechaza una asignación ajena, de otra empresa, auto, lider, y una equipo de la que la persona es el evaluado, sin escribir', async () => {
    const notas = { comentario: 'Buen año', plan: 'Delegar' }
    const casos: [string, string, Record<string, unknown>[]][] = [
      ['ajena', EQ, [asig(EQ, 'equipo', 'otro', 'colab')]],
      ['otra empresa', EQ, [asig(EQ, 'equipo', 'yo', 'colab', { empresa_id: OTRA })]],
      ['auto', AUTO, [asig(AUTO, 'auto', 'yo', 'yo')]],
      ['lider', LID, [asig(LID, 'lider', 'yo', 'jefe')]],
      ['soy el evaluado', RECIBIDA, [asig(RECIBIDA, 'equipo', 'jefe', 'yo')]],
      ['inexistente', INEXISTENTE, [asig(EQ, 'equipo', 'yo', 'colab')]],
    ]
    for (const [nombre, id, asignaciones] of casos) {
      doble.reiniciar()
      escenario({ asignaciones })
      const r = await guardarNotasJefatura(id, notas)
      expect(r.ok, nombre).toBe(false)
      expect(escrituras(), nombre).toEqual([])
    }
  })

  it('guardarNotasJefatura rechaza con ciclo cerrado, con el día de cierre pasado y con la evaluación ya firmada; rechaza 2001 caracteres y tipos raros; guarda recortado con una sola escritura condicionada a firmada_el is null', async () => {
    escenario({ ciclo: { estado: 'cerrado' } })
    expect((await guardarNotasJefatura(EQ, { comentario: 'x' })).ok).toBe(false)

    doble.reiniciar()
    escenario({ ciclo: { cierre: '2026-12-10' } })
    expect((await guardarNotasJefatura(EQ, { comentario: 'x' })).ok).toBe(false)

    doble.reiniciar()
    escenario({ asignaciones: [asig(EQ, 'equipo', 'yo', 'colab', { firmada_el: '2026-12-05T10:00:00Z' })] })
    const firmada = await guardarNotasJefatura(EQ, { comentario: 'x' })
    expect(firmada.ok).toBe(false)
    expect(error(firmada)).toMatch(/firm/i)
    expect(escrituras()).toEqual([])

    doble.reiniciar()
    escenario()
    for (const entrada of [
      { comentario: 'x'.repeat(2001) },
      { plan: 'x'.repeat(2001) },
      { comentario: 42 },
      { plan: ['a'] },
      'texto suelto',
      null,
      [1, 2],
    ]) {
      const r = await guardarNotasJefatura(EQ, entrada)
      expect(r.ok, JSON.stringify(entrada).slice(0, 40)).toBe(false)
    }
    expect(escrituras()).toEqual([])

    const ok = await guardarNotasJefatura(EQ, { comentario: '  Buen año  ', plan: ' Delegar más ', empresa_id: OTRA, evaluador_id: 'otro' })
    expect(ok).toEqual({ ok: true })
    const ups = escrituras()
    expect(ups).toHaveLength(1)
    expect(ups[0]!.tabla).toBe('rrhh_eval_asignaciones')
    expect(ups[0]!.op).toBe('update')
    expect(ups[0]!.payload).toEqual({ comentario_jefatura: 'Buen año', plan_accion: 'Delegar más' })
    expect(ups[0]!.filtros).toContain(`eq:id=${EQ}`)
    expect(ups[0]!.filtros).toContain('is:firmada_el=null')
    expect(ups[0]!.filtros).toContain('eq:evaluador_id=yo')
    expect(ups[0]!.filtros).toContain('eq:tipo=equipo')
    expect(m.revalidar).toHaveBeenCalled()
  })

  it('guardarNotasJefatura solo toca el campo que viene (salir de un campo no borra el otro)', async () => {
    escenario()
    expect((await guardarNotasJefatura(EQ, { plan: 'Solo el plan' })).ok).toBe(true)
    expect(escrituras()[0]!.payload).toEqual({ plan_accion: 'Solo el plan' })
  })

  it('guardarNotasJefatura con cero filas (la persona firmó entre la lectura y la escritura) dice que ya se firmó', async () => {
    escenario()
    doble.escrituras.set('rrhh_eval_asignaciones', { data: [], error: null })
    const r = await guardarNotasJefatura(EQ, { comentario: 'x' })
    expect(r.ok).toBe(false)
    expect(error(r)).toMatch(/ya se firm/i)
  })
})

describe('firmarEvaluacionRecibida', () => {
  it('firmarEvaluacionRecibida rechaza una asignación de otra persona (incluida la del propio líder como evaluador), de otra empresa, de tipo lider/auto, no enviada e inexistente, sin escribir', async () => {
    const auto = asig(AUTO, 'auto', 'yo', 'yo')
    const casos: [string, string, Record<string, unknown>[]][] = [
      ['otra persona', RECIBIDA, [auto, asig(RECIBIDA, 'equipo', 'jefe', 'otro')]],
      ['yo como líder evaluador', EQ, [auto, asig(EQ, 'equipo', 'yo', 'colab')]],
      ['otra empresa', RECIBIDA, [auto, asig(RECIBIDA, 'equipo', 'jefe', 'yo', { empresa_id: OTRA })]],
      ['lider', LID, [auto, asig(LID, 'lider', 'jefe', 'yo')]],
      ['auto', AUTO, [auto]],
      ['no enviada', RECIBIDA, [auto, asig(RECIBIDA, 'equipo', 'jefe', 'yo', { estado: 'en_curso', enviada_el: null })]],
      ['inexistente', INEXISTENTE, [auto, asig(RECIBIDA, 'equipo', 'jefe', 'yo')]],
    ]
    for (const [nombre, id, asignaciones] of casos) {
      doble.reiniciar()
      escenario({ asignaciones })
      const r = await firmarEvaluacionRecibida(id, { comentario: 'De acuerdo' })
      expect(r.ok, nombre).toBe(false)
      expect(escrituras(), nombre).toEqual([])
      expect(doble.de('rrhh_eval_respuestas'), nombre).toEqual([])
    }
    // Un id que no es uuid y quien no está en el padrón.
    expect((await firmarEvaluacionRecibida('no-uuid', {})).ok).toBe(false)
    m.yo = null
    expect((await firmarEvaluacionRecibida(RECIBIDA, {})).ok).toBe(false)
    expect(escrituras()).toEqual([])
  })

  it('firmarEvaluacionRecibida rechaza si la autoevaluación de la persona no está enviada, si no es la más reciente (cambio de líder) y si ya está firmada', async () => {
    escenario({ asignaciones: [asig(AUTO, 'auto', 'yo', 'yo', { estado: 'en_curso', enviada_el: null }), asig(RECIBIDA, 'equipo', 'jefe', 'yo')] })
    const sinAuto = await firmarEvaluacionRecibida(RECIBIDA, {})
    expect(sinAuto.ok).toBe(false)
    expect(error(sinAuto)).toMatch(/autoevaluaci/i)

    doble.reiniciar()
    escenario({ asignaciones: [asig(RECIBIDA, 'equipo', 'jefe', 'yo')] })
    expect((await firmarEvaluacionRecibida(RECIBIDA, {})).ok).toBe(false)

    doble.reiniciar()
    escenario({
      asignaciones: [
        asig(AUTO, 'auto', 'yo', 'yo'),
        asig(ANTERIOR, 'equipo', 'exjefe', 'yo', { enviada_el: '2026-03-01T10:00:00Z' }),
        asig(RECIBIDA, 'equipo', 'jefe', 'yo', { enviada_el: '2026-06-01T10:00:00Z' }),
      ],
    })
    const vieja = await firmarEvaluacionRecibida(ANTERIOR, {})
    expect(vieja.ok).toBe(false)
    expect(error(vieja)).toMatch(/reciente/i)
    expect(escrituras()).toEqual([])
    // La más reciente sí se firma.
    expect((await firmarEvaluacionRecibida(RECIBIDA, {})).ok).toBe(true)

    doble.reiniciar()
    escenario({ asignaciones: [asig(AUTO, 'auto', 'yo', 'yo'), asig(RECIBIDA, 'equipo', 'jefe', 'yo', { firmada_el: '2026-12-01T10:00:00Z' })] })
    const yaFirmada = await firmarEvaluacionRecibida(RECIBIDA, {})
    expect(yaFirmada.ok).toBe(false)
    expect(error(yaFirmada)).toMatch(/ya se firm/i)
    expect(escrituras()).toEqual([])
  })

  it('firmarEvaluacionRecibida firma con ciclo abierto y con ciclo cerrado, rechaza con ciclo en borrador, y guarda firmada_por_email de la sesión y comentario_colaborador recortado; el comentario de 2001 caracteres se rechaza sin escribir', async () => {
    escenario()
    const r = await firmarEvaluacionRecibida(RECIBIDA, { comentario: '  Estoy de acuerdo  ' })
    expect(r.ok).toBe(true)
    const firmadaEl = (r as { firmadaEl: string }).firmadaEl
    expect(Number.isNaN(Date.parse(firmadaEl))).toBe(false)
    const ups = escrituras()
    expect(ups).toHaveLength(1)
    expect(ups[0]!.tabla).toBe('rrhh_eval_asignaciones')
    expect(ups[0]!.payload).toEqual({ firmada_el: firmadaEl, firmada_por_email: 'yo@mpl.hn', comentario_colaborador: 'Estoy de acuerdo' })
    expect(ups[0]!.filtros).toContain(`eq:id=${RECIBIDA}`)
    expect(ups[0]!.filtros).toContain('eq:estado=enviada')
    expect(ups[0]!.filtros).toContain('is:firmada_el=null')
    expect(ups[0]!.filtros).toContain('eq:evaluado_id=yo')
    expect(ups[0]!.filtros).toContain('eq:tipo=equipo')
    expect(m.revalidar).toHaveBeenCalledWith('/portales/rrhh/mis-evaluaciones', 'layout')

    doble.reiniciar()
    escenario({ ciclo: { estado: 'cerrado', cierre: '2026-11-30' } })
    expect((await firmarEvaluacionRecibida(RECIBIDA, {})).ok).toBe(true)
    expect(escrituras()[0]!.payload).toMatchObject({ comentario_colaborador: '' })

    doble.reiniciar()
    escenario({ ciclo: { estado: 'borrador' } })
    expect((await firmarEvaluacionRecibida(RECIBIDA, {})).ok).toBe(false)
    expect(escrituras()).toEqual([])

    doble.reiniciar()
    escenario()
    expect((await firmarEvaluacionRecibida(RECIBIDA, { comentario: 'x'.repeat(2001) })).ok).toBe(false)
    expect((await firmarEvaluacionRecibida(RECIBIDA, { comentario: 7 })).ok).toBe(false)
    expect((await firmarEvaluacionRecibida(RECIBIDA, 'suelto')).ok).toBe(false)
    expect(escrituras()).toEqual([])
  })

  it('firmarEvaluacionRecibida dos llamadas seguidas: la segunda devuelve el error de «ya se firmó» y no duplica', async () => {
    escenario()
    expect((await firmarEvaluacionRecibida(RECIBIDA, {})).ok).toBe(true)
    // La segunda llega cuando la lectura aún no la ve firmada (dos pestañas): el UPDATE condicionado a
    // `firmada_el is null` no toca filas.
    doble.escrituras.set('rrhh_eval_asignaciones', { data: [], error: null })
    const segunda = await firmarEvaluacionRecibida(RECIBIDA, {})
    expect(segunda.ok).toBe(false)
    expect(error(segunda)).toMatch(/ya se firm/i)
    const ups = doble.de('rrhh_eval_asignaciones', 'update')
    expect(ups).toHaveLength(2)
    for (const u of ups) expect(u.filtros).toContain('is:firmada_el=null')
  })

  it('firmarEvaluacionRecibida ignora cualquier empresa_id/evaluado_id/firmada_por_email del payload', async () => {
    escenario()
    const r = await firmarEvaluacionRecibida(RECIBIDA, {
      comentario: 'ok', empresa_id: OTRA, evaluado_id: 'otro', firmada_por_email: 'intruso@x.com', firmada_el: '2000-01-01',
    })
    expect(r.ok).toBe(true)
    const up = escrituras()[0]!
    expect(up.payload).toEqual({ firmada_el: expect.any(String), firmada_por_email: 'yo@mpl.hn', comentario_colaborador: 'ok' })
    expect((up.payload as { firmada_el: string }).firmada_el).not.toBe('2000-01-01')
    expect(up.filtros).toContain('eq:evaluado_id=yo')
    expect(up.filtros.join('&')).not.toMatch(/otro|emp-aisa/)
  })
})

describe('código fuente', () => {
  const fuente = readFileSync(new URL('./recibida-actions.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const codigo = (t: string) => t.split('\n').filter(l => {
    const x = l.trimStart()
    return !x.startsWith('*') && !x.startsWith('//') && !x.startsWith('/*')
  }).join('\n')

  it('el archivo recibida-actions.ts exporta solo funciones async, llama al guard de titularidad antes de cualquier escritura y no importa nada de las asignaciones lider', () => {
    expect(fuente.startsWith(`'use server'`)).toBe(true)
    const exportados = [...fuente.matchAll(/^export\s+(.*)$/gm)].map(x => x[1]!)
    expect(exportados.length).toBe(2)
    for (const e of exportados) expect(e).toMatch(/^async function /)

    const guards: Record<string, string> = {
      guardarNotasJefatura: 'await exigirMiAsignacion(',
      firmarEvaluacionRecibida: 'await exigirMiRecibida(',
    }
    for (const [nombre, llamada] of Object.entries(guards)) {
      const i = fuente.indexOf(`export async function ${nombre}`)
      expect(i, nombre).toBeGreaterThan(-1)
      const j = fuente.indexOf('\nexport async function ', i + 1)
      const c = codigo(fuente.slice(i, j === -1 ? undefined : j))
      const guard = c.indexOf(llamada)
      expect(guard, `${nombre} no llama al guard`).toBeGreaterThan(-1)
      for (const escritura of ['.upsert', '.update', '.insert', '.escribir(', '.borrarDonde(', '.upsertarDeDerivacion(']) {
        const pos = c.indexOf(escritura)
        if (pos !== -1) expect(guard, `${nombre}: ${escritura} antes del guard`).toBeLessThan(pos)
      }
      expect(c).not.toMatch(/entrada\??\.(empresa|evaluad|firmada_por)/i)
    }

    const imports = [...fuente.matchAll(/^import .* from ['"](.+)['"]/gm)].map(x => x[1]!)
    for (const i of imports) expect(i).not.toMatch(/lider|resultados/i)
    expect(codigo(fuente)).not.toMatch(/['"]lider['"]/)
    expect(codigo(fuente)).not.toMatch(/\.tabla\(|getSupabase|\.from\(/)
  })
})
