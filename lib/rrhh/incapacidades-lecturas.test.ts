import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'
import { alcanceEquipo, alcancePropio, alcanceTodos } from './alcance'
import { doble } from './pulse/doble-supabase'
import { ANA, BETO, EMP, EMP_AISA } from './tramites/fixtures'

/**
 * Las lecturas de incapacidades llevan DOS filtros encadenados y ninguno reemplaza al otro: el
 * ÁMBITO recorta de qué empresas son las filas, el ALCANCE de qué personas.
 *
 * El doble de Supabase ignora los filtros y los anota, así que lo que se afirma son los filtros que
 * cada lectura pidió.
 */

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  // `getParametrosIncapacidad` filtra con `like`, que el doble no conoce: se anota como un filtro más.
  const conLike = {
    ...supabaseFalso,
    from: (tabla: string) => {
      const b = supabaseFalso.from(tabla)
      return Object.assign(b, { like: () => b })
    },
  }
  return { getSupabase: () => conLike }
})
vi.mock('./solicitudes', () => ({
  getFeriados: async () => ({ fechas: new Set<string>(), aniosConMoviles: new Set([2026]) }),
}))

const { getIncapacidades, getIncapacidadesDe, getIncapacidad } = await import('./incapacidades-server')

const INC = '77777777-7777-4777-8777-777777777777'

const fila = (extra: Record<string, unknown> = {}) => ({
  id: INC, empresa_id: EMP, employee_id: ANA, tipo: 'enfermedad', desde: '2026-03-02', hasta: '2026-03-04',
  dias_boleta: 3, estado: 'registrada', colaborador: { first_name: 'Ana', last_name: 'Pérez' },
  ...extra,
})

beforeEach(() => {
  doble.reiniciar()
  doble.lecturas.set('rrhh_incapacidades', { data: [fila()], error: null })
})

const lecturaDeIncapacidades = () => doble.de('rrhh_incapacidades', 'select')[0]!

describe('getIncapacidades', () => {
  it('una empresa y alcance de equipo: los dos filtros van los dos', async () => {
    await getIncapacidades(ambitoUna(EMP), alcanceEquipo([ANA, BETO]))
    expect(lecturaDeIncapacidades().filtros).toEqual(expect.arrayContaining([
      `eq:empresa_id=${EMP}`, `in:employee_id=[${ANA}|${BETO}]`,
    ]))
  })

  it('alcance todos NO es «sin filtro»: el ámbito sigue acotando por empresa', async () => {
    await getIncapacidades(ambitoUna(EMP), alcanceTodos())
    const { filtros } = lecturaDeIncapacidades()
    expect(filtros).toContain(`eq:empresa_id=${EMP}`)
    expect(filtros.some(f => f.includes('employee_id'))).toBe(false)
  })

  it('consolidado: la lista explícita de empresas', async () => {
    await getIncapacidades(ambitoVarias([EMP, EMP_AISA]), alcanceTodos())
    expect(lecturaDeIncapacidades().filtros).toContain(`in:empresa_id=[${EMP}|${EMP_AISA}]`)
  })

  it('solo vigentes agrega el filtro de estado sin quitar el de empresa', async () => {
    await getIncapacidades(ambitoUna(EMP), alcanceTodos(), { soloVigentes: true })
    expect(lecturaDeIncapacidades().filtros).toEqual(expect.arrayContaining([
      `eq:empresa_id=${EMP}`, 'in:estado=[reportada|registrada]',
    ]))
  })

  it('los días registrados se cuentan con el mismo ámbito', async () => {
    await getIncapacidades(ambitoUna(EMP), alcanceTodos())
    const [dias] = doble.de('rrhh_ausencias', 'select')
    expect(dias!.filtros).toEqual(expect.arrayContaining([`eq:empresa_id=${EMP}`, `in:incapacidad_id=[${INC}]`]))
  })

  it('devuelve la empresa de cada caso: las acciones escriben los días con ella', async () => {
    const [i] = await getIncapacidades(ambitoUna(EMP), alcanceTodos())
    expect(i!.empresa_id).toBe(EMP)
  })
})

describe('getIncapacidadesDe', () => {
  it('la ficha de una persona también va acotada por empresa', async () => {
    await getIncapacidadesDe(ambitoUna(EMP), alcancePropio(ANA), ANA)
    expect(lecturaDeIncapacidades().filtros).toEqual(expect.arrayContaining([
      `eq:empresa_id=${EMP}`, `eq:employee_id=${ANA}`,
    ]))
  })
})

describe('getIncapacidad', () => {
  it('lee por id Y por empresa: la relectura de las acciones no cruza empresas', async () => {
    const r = await getIncapacidad(ambitoUna(EMP), INC)
    expect(r?.id).toBe(INC)
    expect(lecturaDeIncapacidades().filtros).toEqual(expect.arrayContaining([
      `eq:id=${INC}`, `eq:empresa_id=${EMP}`,
    ]))
  })

  it('una incapacidad que el ámbito no alcanza devuelve null (la base no la encuentra)', async () => {
    doble.lecturas.set('rrhh_incapacidades', { data: [], error: null })
    expect(await getIncapacidad(ambitoUna(EMP_AISA), INC)).toBeNull()
  })

  it('un error de lectura lanza: no se confunde con «no existe»', async () => {
    doble.lecturas.set('rrhh_incapacidades', { data: null, error: { message: 'boom' } })
    await expect(getIncapacidad(ambitoUna(EMP), INC)).rejects.toThrow('boom')
  })
})
