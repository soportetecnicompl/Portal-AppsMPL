import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Las lecturas de solicitudes y ausencias llevan DOS filtros encadenados, y ninguno reemplaza al otro:
 * el ámbito recorta de qué empresas, el alcance de qué personas. El doble de Supabase ignora los
 * filtros a propósito pero los anota, así que acá se afirma lo que se le PIDIÓ a la base.
 */

vi.mock('@/lib/supabase/server', async () => {
  const { supabaseFalso } = await import('./pulse/doble-supabase')
  return { getSupabase: () => supabaseFalso }
})

const { doble } = await import('./pulse/doble-supabase')
const { getSolicitudes, getSolicitud, getAusencias, getAusenciasDelRango, getAusenciasDelDepartamento } =
  await import('./solicitudes')
const { alcanceEquipo, alcanceTodos } = await import('./alcance')
const { ambitoUna, ambitoVarias } = await import('@/lib/empresas/ambito')

const UNA = ambitoUna('A')
const VARIAS = ambitoVarias(['A', 'B'])

const filtros = (tabla: string) => doble.de(tabla, 'select')[0]!.filtros

beforeEach(() => doble.reiniciar())

describe('getSolicitudes', () => {
  it('pide las solicitudes de la empresa del ámbito', async () => {
    await getSolicitudes(UNA, alcanceTodos())
    expect(filtros('rrhh_solicitudes')).toContain('eq:empresa_id=A')
  })

  it('en consolidado pide las empresas de la lista, no todas', async () => {
    await getSolicitudes(VARIAS, alcanceTodos())
    expect(filtros('rrhh_solicitudes')).toContain('in:empresa_id=[A|B]')
  })

  it('el alcance se aplica ADEMÁS del ámbito, no en vez de él', async () => {
    await getSolicitudes(UNA, alcanceEquipo(['e1', 'e2']))
    expect(filtros('rrhh_solicitudes')).toEqual(
      expect.arrayContaining(['eq:empresa_id=A', 'in:employee_id=[e1|e2]']),
    )
  })

  it('los filtros del llamador se suman a los dos', async () => {
    await getSolicitudes(UNA, alcanceEquipo(['e1']), { estado: 'pendiente', employeeId: 'e1' })
    expect(filtros('rrhh_solicitudes')).toEqual(
      expect.arrayContaining(['eq:empresa_id=A', 'eq:estado=pendiente', 'eq:employee_id=e1', 'in:employee_id=[e1]']),
    )
  })
})

describe('getSolicitud', () => {
  it('pide la fila por id dentro de la empresa del ámbito y del alcance', async () => {
    await getSolicitud(UNA, alcanceEquipo(['e1']), 's1')
    expect(filtros('rrhh_solicitudes')).toEqual(
      expect.arrayContaining(['eq:empresa_id=A', 'eq:id=s1', 'in:employee_id=[e1]']),
    )
  })

  it('en consolidado filtra por la lista de empresas', async () => {
    await getSolicitud(VARIAS, alcanceTodos(), 's1')
    expect(filtros('rrhh_solicitudes')).toContain('in:empresa_id=[A|B]')
  })
})

describe('getAusencias', () => {
  it('pide las ausencias de la persona dentro de la empresa del ámbito', async () => {
    await getAusencias(UNA, alcanceTodos(), 'e1', { desde: '2026-01-01', hasta: '2026-12-31' })
    expect(filtros('rrhh_ausencias')).toEqual(
      expect.arrayContaining(['eq:empresa_id=A', 'eq:employee_id=e1', 'not:fecha.lt=2026-01-01', 'not:fecha.gt=2026-12-31']),
    )
  })

  it('una persona fuera del alcance no llega a la base', async () => {
    expect(await getAusencias(UNA, alcanceEquipo(['e1']), 'e2')).toEqual([])
    expect(doble.de('rrhh_ausencias')).toHaveLength(0)
  })
})

describe('getAusenciasDelRango', () => {
  it('pide las ausencias de la empresa del ámbito', async () => {
    await getAusenciasDelRango(UNA, alcanceTodos(), '2026-11-01', '2026-11-30')
    expect(filtros('rrhh_ausencias')).toContain('eq:empresa_id=A')
  })

  it('en consolidado pide las empresas de la lista, no todas', async () => {
    await getAusenciasDelRango(VARIAS, alcanceTodos(), '2026-11-01', '2026-11-30')
    expect(filtros('rrhh_ausencias')).toContain('in:empresa_id=[A|B]')
  })

  it('el alcance se aplica ADEMÁS del ámbito, y el rango se conserva', async () => {
    await getAusenciasDelRango(UNA, alcanceEquipo(['e1']), '2026-11-01', '2026-11-30')
    expect(filtros('rrhh_ausencias')).toEqual(
      expect.arrayContaining([
        'eq:empresa_id=A', 'in:employee_id=[e1]', 'not:fecha.lt=2026-11-01', 'not:fecha.gt=2026-11-30',
      ]),
    )
  })
})

describe('getAusenciasDelDepartamento', () => {
  it('la lectura de ausencias también va acotada a la empresa del ámbito', async () => {
    await getAusenciasDelDepartamento(UNA, 'e1', '2026-11-01', '2026-11-30')
    expect(filtros('rrhh_ausencias')).toEqual(
      expect.arrayContaining(['eq:empresa_id=A', 'in:employee_id=[e1]']),
    )
  })
})
