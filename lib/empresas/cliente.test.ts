import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias } from './ambito'
import type { TablaConEmpresa } from './tablas'

// El cliente hace IO, así que el módulo de Supabase se reemplaza por un doble que registra lo que
// se le pidió. No se prueba que PostgREST funcione —eso es de Supabase—: se prueba que el cliente
// NUNCA deje pasar una consulta sin filtro, que inyecte la empresa al insertar, y que una
// escritura que no tocó filas no se reporte como éxito.

// `assets` y `tickets` todavía no están en TABLAS_CON_EMPRESA —las agrega la Task 3—, así que se
// castean acá. Este test verifica el COMPORTAMIENTO genérico del cliente (que filtra, que inyecta
// la empresa, que cero filas no es éxito), no que estas dos tablas en particular ya sean de
// tenant: esa lista y su guardián son responsabilidad de lib/empresas/tablas.test.ts.
const ASSETS = 'assets' as TablaConEmpresa
const TICKETS = 'tickets' as TablaConEmpresa

/** Doble del builder de PostgREST. Registra la cadena de llamadas y devuelve lo que se le diga. */
class BuilderFalso {
  llamadas: string[] = []
  constructor(private respuesta: { data: unknown[] | null; error: { message: string } | null }) {}
  select(columnas: string) { this.llamadas.push(`select(${columnas})`); return this }
  insert(fila: unknown) { this.llamadas.push(`insert(${JSON.stringify(fila)})`); return this }
  update(cambios: unknown) { this.llamadas.push(`update(${JSON.stringify(cambios)})`); return this }
  delete() { this.llamadas.push('delete()'); return this }
  eq(c: string, v: string) { this.llamadas.push(`eq(${c},${v})`); return this }
  in(c: string, v: string[]) { this.llamadas.push(`in(${c},[${v.join('|')}])`); return this }
  then(resolver: (r: unknown) => unknown) { return Promise.resolve(this.respuesta).then(resolver) }
}

let builder: BuilderFalso
let tablaPedida: string

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: (t: string) => { tablaPedida = t; return builder },
  }),
}))

const { clienteConAmbito } = await import('./cliente')

beforeEach(() => {
  builder = new BuilderFalso({ data: [{ id: 'x' }], error: null })
  tablaPedida = ''
})

describe('db.tabla — lectura', () => {
  it('filtra por empresa_id con eq cuando el ambito es una empresa', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(ASSETS)
    expect(tablaPedida).toBe('assets')
    expect(builder.llamadas).toEqual(['select(*)', 'eq(empresa_id,e-1)'])
  })

  it('filtra con in cuando el ambito es consolidado', () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    db.tabla(ASSETS)
    expect(builder.llamadas).toEqual(['select(*)', 'in(empresa_id,[e-1|e-2])'])
  })

  it('respeta las columnas pedidas, incluidos los joins embebidos', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(ASSETS, '*, employee:employees(first_name)')
    expect(builder.llamadas).toEqual([
      'select(*, employee:employees(first_name))',
      'eq(empresa_id,e-1)',
    ])
  })

  it('el filtro va SIEMPRE: no hay camino que devuelva el builder sin filtrar', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla(TICKETS)
    expect(builder.llamadas.some(l => l.startsWith('eq(empresa_id') || l.startsWith('in(empresa_id'))).toBe(true)
  })
})

describe('db.insertar', () => {
  it('inyecta empresa_id desde el ambito', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.insertar(ASSETS, { brand: 'Dell' })
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-1"})')
  })

  it('IGNORA un empresa_id que venga en la fila: la empresa la decide el ambito', async () => {
    // Si el llamador pudiera elegirla, el formulario volveria a ser una via para escribir en otra
    // empresa — que es justo lo que el §8.1 del diseño saca del formulario de edicion.
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.insertar(ASSETS, { brand: 'Dell', empresa_id: 'e-OTRA' })
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-1"})')
  })

  it('en consolidado LANZA en vez de adivinar la empresa', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await expect(db.insertar(ASSETS, { brand: 'Dell' })).rejects.toThrow(/consolidado/i)
  })
})

describe('db.escribir', () => {
  it('acota por id y por empresa, y pide las filas afectadas', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    const error = await db.escribir(ASSETS, 'a-1', { brand: 'HP' }, 'Ese equipo')
    expect(error).toBeNull()
    expect(builder.llamadas).toEqual([
      'update({"brand":"HP"})',
      'eq(id,a-1)',
      'eq(empresa_id,e-1)',
      'select(id)',
    ])
  })

  it('cero filas afectadas NO es exito', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    const error = await db.escribir(ASSETS, 'a-ajeno', { brand: 'HP' }, 'Ese equipo')
    expect(error).toBe('Ese equipo no existe o está fuera de tu ámbito')
  })

  it('propaga el error de la base cuando lo hay', async () => {
    builder = new BuilderFalso({ data: null, error: { message: 'boom' } })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.escribir(ASSETS, 'a-1', { brand: 'HP' }, 'Ese equipo')).toBe('boom')
  })
})

describe('db.borrar', () => {
  it('acota por id y por empresa', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrar(ASSETS, 'a-1', 'Ese equipo')).toBeNull()
    expect(builder.llamadas).toEqual(['delete()', 'eq(id,a-1)', 'eq(empresa_id,e-1)', 'select(id)'])
  })

  it('cero filas borradas NO es exito', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrar(ASSETS, 'a-ajeno', 'Ese equipo')).toBe('Ese equipo no existe o está fuera de tu ámbito')
  })
})
