import { describe, it, expect, vi, beforeEach } from 'vitest'
import { alcanceEquipo, alcanceTodos } from '../alcance'
import { ambitoUna } from '@/lib/empresas/ambito'
import { getAnalitica, type ContextoAnalitica, type ParametrosAnalitica } from './analitica-server'

/**
 * El doble cerrojo de alcance de `getAnalitica`, EJERCITADO.
 *
 * `getAusenciasDelRango` y las tablas satélite no aplican el ámbito de empresa: con alcance `todos`
 * en una sola empresa traen filas de las demás. Lo que las frena es `soloDelConjunto` (y el
 * `continue` del bucle de saldos), y quitar cualquiera de los dos no rompe ningún otro test.
 *
 * Por eso cada lectura devuelve, además de las filas de las personas del alcance, filas de una
 * persona AJENA (`x9`). El doble de Supabase ignora los filtros a propósito: así lo único que
 * separa a `x9` de las cifras es el filtro en memoria que este archivo defiende.
 */

const HOY = '2026-05-20'
const RANGO = { desde: '2026-05-01', hasta: '2026-05-31' }
const DIA = '2026-05-12'

const estado = vi.hoisted(() => ({
  filas: {} as Record<string, unknown[]>,
  errores: {} as Record<string, string>,
  ausenciasMes: [] as unknown[],
  ausenciasHoy: [] as unknown[],
  saldos: new Map<string, unknown>(),
  getSaldosDelPadron: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: (tabla: string) => {
      const respuesta = () => ({
        data: estado.filas[tabla] ?? [],
        error: estado.errores[tabla] ? { message: estado.errores[tabla] } : null,
      })
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'neq', 'not', 'in', 'order', 'limit', 'gte', 'lte']) b[m] = () => b
      b.maybeSingle = () => Promise.resolve(respuesta())
      b.then = (ok: (r: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(respuesta()).then(ok, ko)
      return b
    },
  }),
}))

vi.mock('../queries', () => ({
  getColaboradores: async () => [
    persona('e1', 'Ana', 'Pérez'),
    persona('e2', 'Luis', 'Mejía'),
  ],
}))

vi.mock('../solicitudes', () => ({
  getAusenciasDelRango: async (_a: unknown, desde: string, hasta: string) =>
    desde === HOY && hasta === HOY ? estado.ausenciasHoy : estado.ausenciasMes,
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set<number>() }),
}))

vi.mock('../saldo-server', () => ({
  getSaldosDelPadron: (...args: unknown[]) => {
    estado.getSaldosDelPadron(...args)
    return Promise.resolve(estado.saldos)
  },
}))

function persona(id: string, first_name: string, last_name: string) {
  return {
    id, first_name, last_name, email: `${id}@mpl.hn`, sede: 'TGU', dept: 'Operaciones',
    empresa_id: 'emp1', departamento_id: 'd1', puesto_id: null, jefe_id: null, tipo_contrato: 'indefinido',
    estado_laboral: 'activo', status: 'active', start_date: '2020-01-01', end_date: null,
  }
}

const ausencia = (employee_id: string, fecha: string, tipo: string, colaborador: string) => ({
  id: `${employee_id}-${fecha}-${tipo}`, employee_id, fecha, tipo, origen: 'solicitud', solicitud_id: null,
  periodo_id: null, colaborador, sede: 'TGU', departamento: 'Operaciones', departamentoId: 'd1',
})

const saldo = (disponible: number) => ({ saldo: { disponible, detalle: [] } })

/** Carga los doubles. `conAjenos` agrega las filas de `x9`, que no está en el conjunto. */
function cargar(conAjenos: boolean) {
  estado.errores = {}
  estado.getSaldosDelPadron.mockClear()
  estado.filas = {
    rrhh_incapacidades: [
      { id: 'i1', employee_id: 'e1', tipo: 'enfermedad', desde: '2026-05-05', hasta: '2026-05-06', estado: 'registrada' },
      ...(conAjenos
        ? [{ id: 'i9', employee_id: 'x9', tipo: 'accidente', desde: '2026-05-01', hasta: '2026-05-31', estado: 'registrada' }]
        : []),
    ],
    rrhh_contratos: [
      { id: 'c1', employee_id: 'e1', tipo: 'plazo', fecha_fin: '2026-05-30', vigente: true },
      ...(conAjenos
        ? [
            { id: 'c9', employee_id: 'x9', tipo: 'plazo', fecha_fin: '2026-05-25', vigente: true },
            { id: 'c8', employee_id: 'x9', tipo: 'plazo', fecha_fin: '2026-01-01', vigente: true },
            { id: 'c7', employee_id: 'x9', tipo: 'plazo', fecha_fin: '2026-07-10', vigente: true },
          ]
        : []),
    ],
    rrhh_evaluaciones: [
      { id: 'v1', employee_id: 'e1', estado: 'firmada', enviada_el: null, created_at: '2026-05-10T10:00:00Z' },
      ...(conAjenos
        ? [
            { id: 'v9', employee_id: 'x9', estado: 'firmada', enviada_el: null, created_at: '2026-05-11T10:00:00Z' },
            { id: 'v8', employee_id: 'x9', estado: 'borrador', enviada_el: null, created_at: '2026-05-11T10:00:00Z' },
          ]
        : []),
    ],
    rrhh_procesos: [
      { id: 'p1', employee_id: 'e1', tipo: 'onboarding', estado: 'abierto' },
      ...(conAjenos ? [{ id: 'p9', employee_id: 'x9', tipo: 'offboarding', estado: 'abierto' }] : []),
    ],
    rrhh_departamentos: [{ id: 'd1', nombre: 'Operaciones' }],
  }
  estado.ausenciasMes = [
    ausencia('e1', DIA, 'permiso_con_sueldo', 'Ana Pérez'),
    ausencia('e2', DIA, 'permiso_sin_sueldo', 'Luis Mejía'),
    ...(conAjenos
      ? [
          ausencia('x9', DIA, 'falta_injustificada', 'Zoe Ajena'),
          ausencia('x9', '2026-05-13', 'falta_injustificada', 'Zoe Ajena'),
          ausencia('x9', '2026-05-14', 'incapacidad', 'Zoe Ajena'),
        ]
      : []),
  ]
  estado.ausenciasHoy = [
    ausencia('e1', HOY, 'incapacidad', 'Ana Pérez'),
    ausencia('e2', HOY, 'falta_injustificada', 'Luis Mejía'),
    ...(conAjenos ? [ausencia('x9', HOY, 'incapacidad', 'Zoe Ajena')] : []),
  ]
  estado.saldos = new Map<string, unknown>([
    ['e1', saldo(10)],
    ['e2', saldo(5)],
    ...(conAjenos ? [['x9', saldo(100)] as [string, unknown]] : []),
  ])
}

const ctxTodos = (): ContextoAnalitica => ({
  ambito: ambitoUna('emp1'), alcance: alcanceTodos(), empresas: [], miEmployeeId: null,
})
const ctxEquipo = (): ContextoAnalitica => ({
  ambito: ambitoUna('emp1'), alcance: alcanceEquipo(['e1', 'e2']), empresas: [], miEmployeeId: null,
})
const params: ParametrosAnalitica = { rango: RANGO, comparar: false, hoy: HOY }

beforeEach(() => cargar(true))

describe('getAnalitica — el doble cerrojo de alcance (alcance todos, una sola empresa)', () => {
  it('las ausencias de alguien ajeno no entran en los días ni en el desglose por tipo', async () => {
    const r = await getAnalitica(ctxTodos(), params)
    expect(r.ausentismo.diasAusencia.actual).toBe(2)
    const tipos = r.ausentismo.porTipo.map(t => t.tipo)
    expect(tipos).not.toContain('falta_injustificada')
    expect(tipos).not.toContain('incapacidad')
    cargar(false)
    const sin = await getAnalitica(ctxTodos(), params)
    expect(r.ausentismo.diasAusencia).toEqual(sin.ausentismo.diasAusencia)
    expect(r.ausentismo.porTipo).toEqual(sin.ausentismo.porTipo)
  })

  it('las filas ajenas de incapacidades, contratos, evaluaciones y procesos no cambian ninguna cifra', async () => {
    const r = await getAnalitica(ctxTodos(), params)
    expect(r.ausentismo.incapacidades).toEqual([{ tipo: 'enfermedad', casos: 1, dias: 2 }])
    expect(r.contratos.d30).toBe(1)
    expect(r.contratos.d60).toBe(0)
    expect(r.contratos.d90).toBe(0)
    expect(r.contratos.vencidos).toBe(0)
    expect(r.contratos.evaluaciones).toEqual({ borrador: 0, enviada: 0, firmada: 1 })
    expect(r.contratos.procesos).toEqual({ onboarding: 1, offboarding: 0 })
    cargar(false)
    const sin = await getAnalitica(ctxTodos(), params)
    expect(r.ausentismo.incapacidades).toEqual(sin.ausentismo.incapacidades)
    expect(r.contratos).toEqual(sin.contratos)
  })

  it('el saldo de alguien ajeno en el padrón no entra en el total de vacaciones', async () => {
    const r = await getAnalitica(ctxTodos(), params)
    expect(r.vacaciones.total).toBe(15)
    expect(r.vacaciones.sobreUmbral).toBe(0)
  })

  it('nombresDePersonas son exactamente las del alcance y fueraHoy no nombra a nadie ajeno', async () => {
    const r = await getAnalitica(ctxTodos(), params)
    expect(r.nombresDePersonas).toEqual({ e1: 'Ana Pérez', e2: 'Luis Mejía' })
    const nombres = r.ausentismo.fueraHoy.map(f => f.colaborador)
    expect(nombres.sort()).toEqual(['Ana Pérez', 'Luis Mejía'])
    expect(JSON.stringify(r)).not.toContain('Zoe')
  })
})

describe('getAnalitica — velo de los tipos sensibles de hoy', () => {
  it('equipo sin id propio vela incapacidad y falta injustificada (falla cerrado)', async () => {
    const r = await getAnalitica(ctxEquipo(), params)
    const tipos = r.ausentismo.fueraHoy.flatMap(f => f.tipos)
    expect(tipos).toHaveLength(2)
    expect(tipos).not.toContain('incapacidad')
    expect(tipos).not.toContain('falta_injustificada')
  })

  it('todos ve los tipos reales', async () => {
    const r = await getAnalitica(ctxTodos(), params)
    const porNombre = Object.fromEntries(r.ausentismo.fueraHoy.map(f => [f.colaborador, f.tipos]))
    expect(porNombre).toEqual({ 'Ana Pérez': ['incapacidad'], 'Luis Mejía': ['falta_injustificada'] })
  })
})

describe('getAnalitica — una lectura que falla no es "sin datos"', () => {
  it.each(['rrhh_incapacidades', 'rrhh_contratos', 'rrhh_evaluaciones', 'rrhh_procesos', 'rrhh_departamentos'])(
    'si %s devuelve error, rechaza',
    async tabla => {
      estado.errores = { [tabla]: 'boom' }
      await expect(getAnalitica(ctxTodos(), params)).rejects.toThrow(/boom/)
    },
  )
})

describe('getAnalitica — vacaciones es la foto de hoy', () => {
  it('los saldos se piden con la fecha real de hoy aunque el periodo sea pasado', async () => {
    await getAnalitica(ctxTodos(), { rango: { desde: '2025-01-01', hasta: '2025-01-31' }, comparar: false, hoy: HOY })
    expect(estado.getSaldosDelPadron).toHaveBeenCalledTimes(1)
    expect(estado.getSaldosDelPadron.mock.calls[0]![0]).toBe(HOY)
  })
})
