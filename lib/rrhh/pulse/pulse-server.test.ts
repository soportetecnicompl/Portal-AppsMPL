import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna } from '@/lib/empresas/ambito'
import { TABLAS_CON_EMPRESA } from '@/lib/empresas/tablas'
import { doble } from './doble-supabase'
import type { FilaRespuesta } from './respuesta'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const { getRondasPendientes, registrarRespuesta } = await import('./pulse-server')

const EMP = 'emp-mpl'
const AMBITO = ambitoUna(EMP)
const HOY = '2026-10-15'
const ronda = (id: string, extra: Record<string, unknown> = {}) => ({
  id, nombre: `Ronda ${id}`, estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-31',
  empresa_id: EMP, departamento_id: null, sede: null, corte: 'departamento', creada_por: 'rrhh@mpl.hn',
  created_at: '2026-10-01T12:00:00Z', mezclada_el: null, ...extra,
})

beforeEach(() => {
  doble.reiniciar()
  doble.lecturas.set('employees', {
    data: [{ id: 'e1', empresa_id: EMP, departamento_id: 'd1', sede: 'TGU', status: 'active' }], error: null,
  })
})

describe('las tablas del Pulse con empresa están bajo el guardián', () => {
  it('rondas y respuestas solo se consultan con ámbito', () => {
    expect(TABLAS_CON_EMPRESA).toContain('rrhh_pulse_rondas')
    expect(TABLAS_CON_EMPRESA).toContain('rrhh_pulse_respuestas')
  })
})

describe('getRondasPendientes', () => {
  it('devuelve solo las abiertas hoy, del destino y sin responder, con sus preguntas en orden', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', {
      data: [
        ronda('r1'),
        ronda('r2', { cierra: '2026-10-05' }),       // ya cerró por fecha
        ronda('r3', { departamento_id: 'd2' }),      // otro departamento
        ronda('r4', { sede: 'SPS' }),                // otra sede
        ronda('r5'),                                 // ya respondida
        ronda('r6', { abre: '2026-10-20' }),         // todavía no abre
        ronda('r7', { empresa_id: 'emp-aisa' }),     // otra empresa (el doble no filtra: lo frena el destino)
        ronda('r8', { mezclada_el: '2026-10-10T00:00:00Z' }), // ya mezclada: definitiva
        ronda('r9', { estado: 'cerrada' }),                   // cerrada aunque las fechas y el destino sirvan
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_pulse_participacion', { data: [{ ronda_id: 'r5' }], error: null })
    doble.lecturas.set('rrhh_pulse_ronda_preguntas', {
      data: [
        { ronda_id: 'r1', orden: 2, texto: '¿Recomendarías MPL?', tipo: 'enps' },
        { ronda_id: 'r1', orden: 1, texto: 'Me siento parte', tipo: 'escala' },
        { ronda_id: 'r5', orden: 1, texto: 'Otra', tipo: 'escala' },
        { ronda_id: 'r3', orden: 1, texto: 'De una ronda que no es candidata', tipo: 'escala' },
      ],
      error: null,
    })

    const r = await getRondasPendientes(AMBITO, 'e1', HOY)

    expect(r.map(x => x.ronda.id)).toEqual(['r1'])
    expect(r[0]!.preguntas.map(p => p.orden)).toEqual([1, 2])
    expect(r[0]!.preguntas.every(p => p.ronda_id === 'r1')).toBe(true)
  })

  it('el objeto que sale no lleva corte, mezcla, autor ni empresa', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda('r1')], error: null })
    doble.lecturas.set('rrhh_pulse_ronda_preguntas', {
      data: [{ ronda_id: 'r1', orden: 1, texto: 'Me siento parte', tipo: 'escala' }], error: null,
    })
    const r = await getRondasPendientes(AMBITO, 'e1', HOY)
    const texto = JSON.stringify(r)
    for (const prohibido of ['corte', 'mezclada_el', 'creada_por', 'created_at', 'empresa_id', 'rrhh@mpl.hn']) {
      expect(texto).not.toContain(prohibido)
    }
    expect(Object.keys(r[0]!.ronda).sort()).toEqual(['abre', 'cierra', 'estado', 'id', 'nombre'])
  })

  it('pide mezclada_el para poder rechazar una ronda ya mezclada', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda('r1')], error: null })
    await getRondasPendientes(AMBITO, 'e1', HOY)
    expect(doble.de('rrhh_pulse_rondas')[0]!.columnas).toContain('mezclada_el')
  })

  it('excluye las ya respondidas: la participación se pregunta por la persona de la sesión', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda('r1')], error: null })
    doble.lecturas.set('rrhh_pulse_participacion', { data: [{ ronda_id: 'r1' }], error: null })
    expect(await getRondasPendientes(AMBITO, 'e1', HOY)).toEqual([])
    expect(doble.de('rrhh_pulse_participacion')[0]!.filtros).toContain('eq:employee_id=e1')
  })

  it('la persona y las rondas se leen con el ámbito de empresa', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda('r1')], error: null })
    await getRondasPendientes(AMBITO, 'e1', HOY)
    expect(doble.de('employees')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    const rondas = doble.de('rrhh_pulse_rondas')[0]!
    expect(rondas.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(rondas.filtros).toContain('eq:estado=abierta')
  })

  it('las tablas sin empresa se filtran por los ids de las rondas ya leídas con ámbito', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda('r1'), ronda('r3', { departamento_id: 'd2' })], error: null })
    await getRondasPendientes(AMBITO, 'e1', HOY)
    expect(doble.de('rrhh_pulse_participacion')[0]!.filtros).toContain('in:ronda_id=[r1]')
    expect(doble.de('rrhh_pulse_ronda_preguntas')[0]!.filtros).toContain('in:ronda_id=[r1]')
  })

  it('sin ficha en el ámbito no hay pendientes y no se consulta nada más', async () => {
    doble.lecturas.set('employees', { data: [], error: null })
    expect(await getRondasPendientes(AMBITO, 'e1', HOY)).toEqual([])
    expect(doble.de('rrhh_pulse_rondas')).toEqual([])
  })

  it('una ficha inactiva o sin empresa no recibe encuestas', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda('r1')], error: null })
    doble.lecturas.set('employees', {
      data: [{ id: 'e1', empresa_id: EMP, departamento_id: 'd1', sede: 'TGU', status: 'inactive' }], error: null,
    })
    expect(await getRondasPendientes(AMBITO, 'e1', HOY)).toEqual([])
    doble.lecturas.set('employees', {
      data: [{ id: 'e1', empresa_id: null, departamento_id: 'd1', sede: 'TGU', status: 'active' }], error: null,
    })
    expect(await getRondasPendientes(AMBITO, 'e1', HOY)).toEqual([])
    expect(doble.de('rrhh_pulse_rondas')).toEqual([])
  })

  it('una lectura que falla lanza: "no hay encuestas" y "falló la consulta" no se ven igual', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: null, error: { message: 'relation does not exist' } })
    await expect(getRondasPendientes(AMBITO, 'e1', HOY)).rejects.toThrow(/relation does not exist/)
  })

  it('no escribe nunca', async () => {
    doble.lecturas.set('rrhh_pulse_rondas', { data: [ronda('r1')], error: null })
    await getRondasPendientes(AMBITO, 'e1', HOY)
    expect(doble.escriturasHechas()).toEqual([])
  })
})

describe('registrarRespuesta', () => {
  const FILAS: FilaRespuesta[] = [
    { orden: 2, valor: 9, texto: null },
    { orden: 1, valor: 4, texto: null },
  ]

  it('escribe por la función SQL, una sola vez, y nunca con inserts sueltos', async () => {
    const r = await registrarRespuesta({ rondaId: 'r1', employeeId: 'e1', filas: FILAS, contacto: null })
    expect(r).toEqual({ ok: true })
    expect(doble.rpcs).toHaveLength(1)
    expect(doble.rpcs[0]!.nombre).toBe('rrhh_pulse_responder')
    expect(doble.rpcs[0]!.params).toMatchObject({ p_ronda_id: 'r1', p_employee_id: 'e1', p_contacto: null })
    expect(doble.anotaciones).toEqual([])
    expect(doble.escriturasHechas()).toEqual([])
  })

  it('las respuestas viajan sin persona ni hora, aunque una fila traiga de más', async () => {
    const colada = { orden: 3, valor: null, texto: 'hola', employee_id: 'e1', hora: '18:03' } as FilaRespuesta
    await registrarRespuesta({ rondaId: 'r1', employeeId: 'e1', filas: [...FILAS, colada], contacto: null })
    const filas = doble.rpcs[0]!.params.p_respuestas as Record<string, unknown>[]
    for (const f of filas) expect(Object.keys(f).sort()).toEqual(['orden', 'texto', 'valor'])
    expect(JSON.stringify(filas)).not.toMatch(/employee|hora|fecha|created/)
  })

  it('respeta el orden en que llegan las filas (ya barajadas por la acción)', async () => {
    await registrarRespuesta({ rondaId: 'r1', employeeId: 'e1', filas: FILAS, contacto: null })
    expect((doble.rpcs[0]!.params.p_respuestas as FilaRespuesta[]).map(f => f.orden)).toEqual([2, 1])
  })

  it('el contacto viaja en su propio parámetro', async () => {
    await registrarRespuesta({ rondaId: 'r1', employeeId: 'e1', filas: FILAS, contacto: 'Llámenme' })
    expect(doble.rpcs[0]!.params.p_contacto).toBe('Llámenme')
    expect(JSON.stringify(doble.rpcs[0]!.params.p_respuestas)).not.toContain('Llámenme')
  })

  it.each([
    'Ya respondiste esta encuesta',
    'La encuesta no está abierta',
    'No estás en el destino de esta encuesta',
  ])('si la función rechaza con "%s", devuelve ese mensaje y no escribe por otro camino', async (mensaje) => {
    doble.rpcRespuesta = { data: null, error: { message: mensaje } }
    const r = await registrarRespuesta({ rondaId: 'r1', employeeId: 'e1', filas: FILAS, contacto: null })
    expect(r).toEqual({ ok: false, error: mensaje })
    expect(doble.anotaciones).toEqual([])
  })

  it('un error desconocido no filtra detalles de SQL: mensaje genérico', async () => {
    doble.rpcRespuesta = {
      data: null,
      error: { message: 'new row for relation "rrhh_pulse_respuestas" violates check constraint "rrhh_pulse_respuestas_valor_check"' },
    }
    const r = await registrarRespuesta({ rondaId: 'r1', employeeId: 'e1', filas: FILAS, contacto: null })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).not.toMatch(/rrhh_pulse|constraint|relation|violates/i)
      expect(r.error.length).toBeGreaterThan(10)
    }
  })
})
