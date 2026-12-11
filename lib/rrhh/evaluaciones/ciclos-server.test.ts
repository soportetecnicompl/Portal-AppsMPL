import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { doble } from '../pulse/doble-supabase'

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('../pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const { getCiclos, sincronizarCiclo } = await import('./ciclos-server')

const EMP = 'emp-mpl'
const OTRA = 'emp-aisa'

const ciclo = (id: string, inicio: string, extra: Record<string, unknown> = {}) => ({
  id, empresa_id: EMP, nombre: `Ciclo ${id}`, inicio, cierre: '2099-12-31', estado: 'abierto',
  abierto_el: '2026-01-02T00:00:00Z', cerrado_el: null, created_at: `${inicio}T00:00:00Z`, ...extra,
})
const asig = (ciclo_id: string, tipo: string, estado: string, empresa_id = EMP) => (
  { ciclo_id, empresa_id, tipo, estado }
)

beforeEach(() => doble.reiniciar())

describe('getCiclos', () => {
  it('getCiclos devuelve solo ciclos de la empresa del ámbito, ordenados, con los conteos por tipo y las enviadas', async () => {
    doble.lecturas.set('rrhh_eval_ciclos', {
      data: [
        ciclo('c-viejo', '2025-01-01', { estado: 'cerrado', cerrado_el: '2025-02-01T00:00:00Z' }),
        ciclo('c-ajeno', '2027-01-01', { empresa_id: OTRA }),
        ciclo('c-nuevo', '2026-06-01'),
        ciclo('c-borrador', '2026-12-01', { estado: 'borrador', abierto_el: null }),
      ],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asig('c-nuevo', 'auto', 'enviada'), asig('c-nuevo', 'auto', 'pendiente'),
        asig('c-nuevo', 'lider', 'enviada'), asig('c-nuevo', 'equipo', 'en_curso'),
        asig('c-viejo', 'auto', 'enviada'),
        asig('c-ajeno', 'auto', 'enviada', OTRA),
      ],
      error: null,
    })
    const r = await getCiclos(ambitoUna(EMP))
    expect(r.map(c => c.id)).toEqual(['c-borrador', 'c-nuevo', 'c-viejo'])
    expect(r[1]).toEqual({
      id: 'c-nuevo', empresaId: EMP, nombre: 'Ciclo c-nuevo', inicio: '2026-06-01', cierre: '2099-12-31', estado: 'abierto',
      abiertoEl: '2026-01-02T00:00:00Z', cerradoEl: null,
      asignaciones: { auto: 2, lider: 1, equipo: 1, enviadas: 1 },
    })
    expect(r[0]!.asignaciones).toEqual({ auto: 0, lider: 0, equipo: 0, enviadas: 0 })
    expect(r[2]!.asignaciones).toEqual({ auto: 1, lider: 0, equipo: 0, enviadas: 1 })
    expect(r[2]!.cerradoEl).toBe('2025-02-01T00:00:00Z')
    // Y se lo pide a la base con el ámbito.
    expect(doble.de('rrhh_eval_ciclos', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(doble.de('rrhh_eval_asignaciones', 'select')[0]!.filtros).toContain(`eq:empresa_id=${EMP}`)
  })

  it('getCiclos no cuenta como enviadas las del líder (solo auto y equipo)', async () => {
    doble.lecturas.set('rrhh_eval_ciclos', { data: [ciclo('c-1', '2026-06-01')], error: null })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asig('c-1', 'lider', 'enviada'), asig('c-1', 'lider', 'enviada'),
        asig('c-1', 'auto', 'enviada'), asig('c-1', 'equipo', 'enviada'), asig('c-1', 'equipo', 'pendiente'),
      ],
      error: null,
    })
    const r = await getCiclos(ambitoUna(EMP))
    expect(r[0]!.asignaciones).toEqual({ auto: 1, lider: 2, equipo: 2, enviadas: 2 })
  })

  it('getCiclos en un consolidado trae las de las empresas del ámbito', async () => {
    doble.lecturas.set('rrhh_eval_ciclos', {
      data: [ciclo('a', '2026-01-01'), ciclo('b', '2026-02-01', { empresa_id: OTRA }), ciclo('c', '2026-03-01', { empresa_id: 'emp-acc' })],
      error: null,
    })
    const r = await getCiclos(ambitoVarias([EMP, OTRA]))
    expect(r.map(c => c.id)).toEqual(['b', 'a'])
    expect(r.map(c => c.empresaId)).toEqual([OTRA, EMP])
  })

  it('getCiclos lanza si la base falla, en vez de devolver una lista vacía', async () => {
    doble.lecturas.set('rrhh_eval_ciclos', { data: null, error: { message: 'caída' } })
    await expect(getCiclos(ambitoUna(EMP))).rejects.toThrow()
  })
})

describe('sincronizarCiclo', () => {
  const emp = (id: string, jefe_id: string | null) => (
    { id, jefe_id, email: `${id}@mpl.hn`, estado_laboral: 'activo', empresa_id: EMP }
  )
  const asignacion = (tipo: string, evaluador_id: string, evaluado_id: string) => (
    { ciclo_id: 'c-1', empresa_id: EMP, tipo, estado: 'pendiente', evaluador_id, evaluado_id }
  )
  function escenario(estado = 'abierto') {
    doble.lecturas.set('rrhh_eval_ciclos', { data: [ciclo('c-1', '2026-06-01', { estado })], error: null })
    doble.lecturas.set('rrhh_eval_ciclo_preguntas', {
      data: [{ ciclo_id: 'c-1', empresa_id: EMP, aplica_auto: true, aplica_lider: true, aplica_equipo: true }],
      error: null,
    })
    doble.lecturas.set('rrhh_eval_asignaciones', {
      data: [
        asignacion('auto', 'A', 'A'), asignacion('auto', 'B', 'B'),
        asignacion('lider', 'B', 'A'), asignacion('equipo', 'A', 'B'),
      ],
      error: null,
    })
    doble.lecturas.set('employees', { data: [emp('A', null), emp('B', 'A'), emp('C', 'A')], error: null })
  }

  it('sincronizarCiclo agrega las asignaciones faltantes, no toca las existentes y rechaza un ciclo no abierto', async () => {
    escenario()
    expect(await sincronizarCiclo(ambitoUna(EMP), 'c-1')).toEqual({ nuevas: 3 })
    const altas = doble.de('rrhh_eval_asignaciones', 'upsert')
    expect(altas).toHaveLength(1)
    expect(altas[0]!.payload).toEqual([
      { ciclo_id: 'c-1', tipo: 'auto', evaluador_id: 'C', evaluado_id: 'C', empresa_id: EMP },
      { ciclo_id: 'c-1', tipo: 'lider', evaluador_id: 'C', evaluado_id: 'A', empresa_id: EMP },
      { ciclo_id: 'c-1', tipo: 'equipo', evaluador_id: 'A', evaluado_id: 'C', empresa_id: EMP },
    ])
    // Solo agrega: ningún update ni delete.
    expect(doble.escriturasHechas()).toHaveLength(1)

    for (const estado of ['cerrado', 'borrador']) {
      doble.reiniciar()
      escenario(estado)
      await expect(sincronizarCiclo(ambitoUna(EMP), 'c-1')).rejects.toThrow('Solo se sincroniza un ciclo abierto')
      expect(doble.escriturasHechas()).toEqual([])
    }
  })

  it('sincronizarCiclo no escribe nada si no hay faltantes y rechaza un ciclo de otra empresa', async () => {
    escenario()
    doble.lecturas.set('employees', { data: [emp('A', null), emp('B', 'A')], error: null })
    expect(await sincronizarCiclo(ambitoUna(EMP), 'c-1')).toEqual({ nuevas: 0 })
    expect(doble.escriturasHechas()).toEqual([])
    await expect(sincronizarCiclo(ambitoUna(OTRA), 'c-1')).rejects.toThrow('Ese ciclo no existe')
  })
})
