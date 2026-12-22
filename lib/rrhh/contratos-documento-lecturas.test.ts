import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alcanceTodos } from './alcance'
import { ambitoUna } from '@/lib/empresas/ambito'

/** Una lectura que falla se lanza: si se descartara, el contrato diría «Faltan datos» sin que falten. */

const e = vi.hoisted(() => ({ falla: '' }))

vi.mock('@/lib/supabase/server', () => {
  const FILAS: Record<string, Record<string, unknown>> = {
    rrhh_contratos: { id: 'c1', employee_id: 'ana', salario_base: 1, moneda: 'HNL' },
    employees: { first_name: 'Ana', last_name: 'Paz', empresa_id: 'a', puesto_id: 'p', departamento_id: 'd' },
  }
  class Consulta {
    constructor(private readonly tabla: string) {}
    select() { return this }
    eq() { return this }
    maybeSingle() {
      return Promise.resolve(this.tabla === e.falla
        ? { data: null, error: { message: 'se cayó' } }
        : { data: FILAS[this.tabla] ?? null, error: null })
    }
  }
  return { getSupabase: () => ({ from: (t: string) => new Consulta(t) }) }
})

const { getDatosDelContrato } = await import('./contratos-documento-server')
const leer = () => getDatosDelContrato(ambitoUna('a'), alcanceTodos(), 'c1', '2026-12-22')

beforeEach(() => { e.falla = '' })

describe('getDatosDelContrato ante un error de lectura', () => {
  it('sin errores devuelve los datos', async () => {
    await expect(leer()).resolves.toMatchObject({ nombre: 'Ana Paz' })
  })

  it.each(['employees', 'rrhh_expediente', 'rrhh_empresas', 'rrhh_puestos', 'rrhh_departamentos'])(
    'lanza si falla %s', async tabla => {
      e.falla = tabla
      await expect(leer()).rejects.toThrow('se cayó')
    },
  )
})
