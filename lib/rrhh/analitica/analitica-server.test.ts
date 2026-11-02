import { describe, it, expect, vi, beforeEach } from 'vitest'
import { alcanceEquipo, alcanceTodos } from '../alcance'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { getAnalitica, type ContextoAnalitica, type ParametrosAnalitica } from './analitica-server'
import { COLUMNAS_PROHIBIDAS } from './columnas'

/**
 * El doble cerrojo de alcance de `getAnalitica`, EJERCITADO.
 *
 * `getAusenciasDelRango` y las incapacidades ya aplican el ámbito de empresa en la consulta, así que
 * para ellas este filtro en memoria es un segundo cerrojo. Las tablas satélite que pasan por el
 * helper `leer()` (contratos, evaluaciones y procesos; las migra el PR 2) todavía NO lo aplican: con
 * alcance `todos` en una sola empresa traen filas de las demás. Lo que las frena es
 * `soloDelConjunto` (y el `continue` del bucle de saldos), y quitar cualquiera de los dos no rompe
 * ningún otro test.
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
  /** Con un mensaje, `getSaldosDelPadron` rechaza (como cuando falla una de sus lecturas). */
  errorDeSaldos: null as string | null,
  getSaldosDelPadron: vi.fn(),
  /** Cada filtro que se encadenó a una consulta, para afirmar el ámbito y el alcance de una lectura. */
  llamadas: [] as { tabla: string; metodo: string; args: unknown[] }[],
}))

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: (tabla: string) => {
      const respuesta = () => ({
        data: estado.filas[tabla] ?? [],
        error: estado.errores[tabla] ? { message: estado.errores[tabla] } : null,
      })
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'neq', 'not', 'in', 'order', 'limit', 'gte', 'lte']) {
        b[m] = (...args: unknown[]) => { estado.llamadas.push({ tabla, metodo: m, args }); return b }
      }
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
  getAusenciasDelRango: async (_ambito: unknown, _a: unknown, desde: string, hasta: string) =>
    desde === HOY && hasta === HOY ? estado.ausenciasHoy : estado.ausenciasMes,
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set<number>() }),
}))

vi.mock('../catalogos', () => ({
  getPuestos: async () => [{ id: 'pu1', nombre: 'Analista de Operaciones' }],
}))

vi.mock('../saldo-server', () => ({
  getSaldosDelPadron: (...args: unknown[]) => {
    estado.getSaldosDelPadron(...args)
    return estado.errorDeSaldos ? Promise.reject(new Error(estado.errorDeSaldos)) : Promise.resolve(estado.saldos)
  },
}))

function persona(id: string, first_name: string, last_name: string) {
  return {
    id, first_name, last_name, email: `${id}@mpl.hn`, sede: 'TGU', dept: 'Operaciones',
    empresa_id: 'emp1', departamento_id: 'd1', puesto_id: 'pu1', jefe_id: null, tipo_contrato: 'indefinido',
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
  estado.llamadas = []
  estado.getSaldosDelPadron.mockClear()
  estado.errorDeSaldos = null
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
const empresaMpl = {
  id: 'emp1', nombre: 'MPL Honduras', razon_social: 'MPL S.A.', rtn: '', codigo: 'MPL',
  es_principal: true, activo: true, created_at: '', updated_at: '',
} as Empresa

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

  it('los nombres son exactamente los del alcance y fueraHoy no nombra a nadie ajeno', async () => {
    const r = await getAnalitica(ctxTodos(), params)
    expect('nombresDePersonas' in r).toBe(false)
    expect(r.detalle.plantilla.map(f => [f.id, f.nombre])).toEqual([['e1', 'Ana Pérez'], ['e2', 'Luis Mejía']])
    const nombres = r.ausentismo.fueraHoy.map(f => f.colaborador)
    expect(nombres.sort()).toEqual(['Ana Pérez', 'Luis Mejía'])
    expect(JSON.stringify(r)).not.toContain('Zoe')
    expect(JSON.stringify(r)).not.toContain('x9')
  })
})

describe('getAnalitica — las incapacidades se leen con ámbito Y con alcance', () => {
  /** Los filtros que recibió la consulta a `rrhh_incapacidades`, como `metodo:columna=valor`. */
  const filtrosDeIncapacidades = () => estado.llamadas
    .filter(l => l.tabla === 'rrhh_incapacidades' && l.metodo !== 'select')
    .map(l => `${l.metodo}:${l.args[0]}=${JSON.stringify(l.args[1] ?? null)}`)

  it('una empresa: el filtro de empresa y el del equipo van los dos', async () => {
    await getAnalitica(ctxEquipo(), params)
    expect(filtrosDeIncapacidades()).toEqual(expect.arrayContaining([
      'eq:empresa_id="emp1"',
      'in:employee_id=["e1","e2"]',
      'eq:estado="registrada"',
    ]))
  })

  it('consolidado: la lista explícita de empresas, nunca «sin filtro»', async () => {
    await getAnalitica({ ...ctxTodos(), ambito: ambitoVarias(['emp1', 'emp2']) }, params)
    expect(filtrosDeIncapacidades()).toContain('in:empresa_id=["emp1","emp2"]')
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

describe('getAnalitica — el detalle por persona', () => {
  it('ninguna lista del detalle trae a alguien ajeno al conjunto (ni su nombre ni su id)', async () => {
    const r = await getAnalitica(ctxTodos(), params)
    const d = r.detalle
    // Las listas que con filas ajenas sin filtrar tendrían a x9: ausencias, incapacidades, contratos,
    // evaluaciones, procesos, saldos y fueraHoy.
    expect(d.ausencias.length).toBeGreaterThan(0)
    expect(d.incapacidades).toHaveLength(1)
    expect(d.contratos).toHaveLength(1)
    expect(d.evaluaciones).toHaveLength(1)
    expect(d.procesos).toHaveLength(1)
    expect(d.saldos.map(s => s.id).sort()).toEqual(['e1', 'e2'])
    expect(d.fueraHoy.map(f => f.id).sort()).toEqual(['e1', 'e2'])
    const json = JSON.stringify(d)
    expect(json).not.toContain('Zoe')
    expect(json).not.toContain('Ajena')
    expect(json).not.toContain('x9')
  })

  it('las filas de las personas del conjunto llevan nombre, departamento, puesto y empresa', async () => {
    const r = await getAnalitica({ ...ctxTodos(), empresas: [empresaMpl] }, params)
    const ana = r.detalle.plantilla.find(f => f.id === 'e1')!
    expect(ana).toMatchObject({
      nombre: 'Ana Pérez', departamento: 'Operaciones', puesto: 'Analista de Operaciones',
      empresa: 'MPL Honduras', sede: 'TGU', tipoContrato: 'indefinido', ingreso: '2020-01-01',
    })
    const inc = r.detalle.incapacidades[0]!
    expect(inc).toMatchObject({ id: 'e1', nombre: 'Ana Pérez', departamento: 'Operaciones' })
    expect(r.detalle.saldos.find(s => s.id === 'e2')).toMatchObject({ nombre: 'Luis Mejía', saldo: 5 })
  })

  it('equipo sin id propio vela los tipos sensibles y no entrega incapacidades', async () => {
    estado.ausenciasMes.push(
      ausencia('e1', '2026-05-15', 'incapacidad', 'Ana Pérez'),
      ausencia('e2', '2026-05-18', 'falta_injustificada', 'Luis Mejía'),
    )
    const r = await getAnalitica(ctxEquipo(), params)
    const tipos = [...r.detalle.ausencias.map(a => a.tipo), ...r.detalle.fueraHoy.flatMap(f => f.tipos)]
    expect(r.detalle.ausencias.length).toBeGreaterThan(2)
    expect(tipos).not.toContain('incapacidad')
    expect(tipos).not.toContain('falta_injustificada')
    expect(r.detalle.incapacidades).toEqual([])
  })

  it('todos conserva el tipo real y trae el caso registrado', async () => {
    estado.ausenciasMes.push(ausencia('e1', '2026-05-15', 'incapacidad', 'Ana Pérez'))
    const r = await getAnalitica(ctxTodos(), params)
    expect(r.detalle.ausencias.map(a => a.tipo)).toContain('incapacidad')
    expect(r.detalle.fueraHoy.find(f => f.id === 'e2')!.tipos).toEqual(['falta_injustificada'])
    expect(r.detalle.incapacidades.map(i => i.tipo)).toEqual(['enfermedad'])
  })

  it('el detalle no lleva palabras prohibidas ni direcciones de contacto', async () => {
    const json = JSON.stringify((await getAnalitica(ctxTodos(), params)).detalle).toLowerCase()
    for (const palabra of COLUMNAS_PROHIBIDAS) expect(json).not.toContain(palabra)
    expect(json).not.toContain('@')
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

describe('getAnalitica — si fallan los saldos, solo se cae la pestaña de Vacaciones', () => {
  it('devuelve el resto del tablero, con los saldos vacíos y la marca de error', async () => {
    cargar(false)
    estado.errorDeSaldos = 'No se pudieron leer las ausencias: boom'
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})

    const r = await getAnalitica(ctxTodos(), params)

    expect(r.saldosEnError).toBe(true)
    expect(r.detalle.saldos).toEqual([])
    expect(r.plantilla.final).toBeGreaterThan(0)
    expect(r.detalle.incapacidades).not.toEqual([])
    expect(consola).toHaveBeenCalled()
    consola.mockRestore()
  })

  it('con los saldos bien, la marca es falsa', async () => {
    cargar(false)
    expect((await getAnalitica(ctxTodos(), params)).saldosEnError).toBe(false)
  })
})

describe('getAnalitica — vacaciones es la foto de hoy', () => {
  it('los saldos se piden con la fecha real de hoy aunque el periodo sea pasado', async () => {
    await getAnalitica(ctxTodos(), { rango: { desde: '2025-01-01', hasta: '2025-01-31' }, comparar: false, hoy: HOY })
    expect(estado.getSaldosDelPadron).toHaveBeenCalledTimes(1)
    expect(estado.getSaldosDelPadron.mock.calls[0]![0]).toBe(HOY)
  })
})
