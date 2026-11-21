import { describe, it, expect } from 'vitest'
import { alcancePropio, alcanceTodos, alcanceEquipo } from './alcance'
import { ambitoUna } from '@/lib/empresas/ambito'
import {
  COLUMNAS_CONTRATO_BASE, COLUMNAS_CONTRATO_COMPLETO,
  COLUMNAS_EXPEDIENTE_BASE, COLUMNAS_EXPEDIENTE_COMPLETO,
} from './compensacion'
import { getContratos, getContratoVigente, getExpediente } from './expediente'
import type { ClienteRrhh } from './cliente'

/**
 * Doble de prueba del builder de PostgREST que RECUERDA lo que se le pidió.
 *
 * Es lo que permite verificar la propiedad que de verdad importa: qué lista de columnas viajó en
 * el `select`. Sin esto solo se podría comprobar que `columnasExpediente()` devuelve lo correcto
 * —que ya lo cubre compensacion.test.ts— y quedaría sin probar la parte donde el error es fácil:
 * que la consulta USE esa lista y no otra.
 */
function espia(filas: unknown[] = []) {
  const visto = {
    tabla: '' as string,
    columnas: '' as string,
    eq: [] as [string, unknown][],
    in: [] as [string, readonly string[]][],
  }
  const consulta = {
    select(columnas: string) { visto.columnas = columnas; return consulta },
    eq(c: string, v: unknown) { visto.eq.push([c, v]); return consulta },
    in(c: string, v: readonly string[]) { visto.in.push([c, v]); return consulta },
    order() { return consulta },
    limit() { return consulta },
    maybeSingle() { return Promise.resolve({ data: filas[0] ?? null, error: null }) },
    then<R>(f: (r: { data: unknown; error: null }) => R) {
      return Promise.resolve({ data: filas, error: null }).then(f)
    },
  }
  const cliente: ClienteRrhh = {
    from(tabla: string) { visto.tabla = tabla; return consulta as never },
  }
  // Desde el PR 2A las dos lecturas de contratos van por el cliente con ÁMBITO, que pide la tabla
  // y las columnas en la misma llamada. El doble recuerda lo mismo por los dos caminos: la
  // propiedad que importa —qué lista de columnas viajó— no cambia.
  const db = {
    tabla(tabla: 'rrhh_contratos', columnas: string) {
      visto.tabla = tabla
      visto.columnas = columnas
      return consulta as never
    },
  }
  return { cliente, db, visto }
}

const AMBITO = ambitoUna('empresa-de-prueba')
const ID = '11111111-1111-1111-1111-111111111111'
const OTRO = '22222222-2222-2222-2222-222222222222'

describe('getExpediente — el cortafuegos aplicado a la consulta', () => {
  it('sin el permiso pide la lista BASE, no la completa', async () => {
    const { cliente, visto } = espia([{ employee_id: ID }])
    await getExpediente(alcanceTodos(), false, ID, cliente)
    expect(visto.columnas).toBe(COLUMNAS_EXPEDIENTE_BASE)
    expect(visto.columnas).not.toContain('cuenta_bancaria')
  })

  it('con el permiso pide la lista completa', async () => {
    const { cliente, visto } = espia([{ employee_id: ID }])
    await getExpediente(alcanceTodos(), true, ID, cliente)
    expect(visto.columnas).toBe(COLUMNAS_EXPEDIENTE_COMPLETO)
    expect(visto.columnas).toContain('cuenta_bancaria')
  })

  it('el discriminante refleja el permiso, no lo que vino en los datos', async () => {
    // La fila trae cuenta_bancaria aunque no se pidió (un caché viejo, un cambio de esquema).
    // El discriminante lo decide el PERMISO, así que la interfaz sigue sin poder leerla.
    const { cliente } = espia([{ employee_id: ID, cuenta_bancaria: '123' }])
    const r = await getExpediente(alcanceTodos(), false, ID, cliente)
    expect(r?.compensacion).toBe(false)
  })

  it('filtra por el empleado pedido Y aplica el alcance', async () => {
    const { cliente, visto } = espia([{ employee_id: ID }])
    await getExpediente(alcanceEquipo([ID, OTRO]), false, ID, cliente)
    expect(visto.eq).toContainEqual(['employee_id', ID])
    expect(visto.in).toContainEqual(['employee_id', [ID, OTRO]])
  })

  it('devuelve null SIN consultar cuando el alcance no alcanza a esa persona', async () => {
    const { cliente, visto } = espia([{ employee_id: OTRO }])
    const r = await getExpediente(alcancePropio(ID), true, OTRO, cliente)
    expect(r).toBeNull()
    expect(visto.tabla, 'no debió tocar la base').toBe('')
  })

  it('un colaborador sí alcanza su propio expediente', async () => {
    const { cliente, visto } = espia([{ employee_id: ID }])
    const r = await getExpediente(alcancePropio(ID), true, ID, cliente)
    expect(r).not.toBeNull()
    expect(visto.columnas).toBe(COLUMNAS_EXPEDIENTE_COMPLETO)
  })
})

describe('getContratos y getContratoVigente', () => {
  it('sin el permiso no piden el salario', async () => {
    const { db, visto } = espia([])
    await getContratos(AMBITO, alcanceTodos(), false, ID, db)
    expect(visto.columnas).toBe(COLUMNAS_CONTRATO_BASE)
    expect(visto.columnas).not.toContain('salario_base')
  })

  it('con el permiso lo piden', async () => {
    const { db, visto } = espia([])
    await getContratos(AMBITO, alcanceTodos(), true, ID, db)
    expect(visto.columnas).toBe(COLUMNAS_CONTRATO_COMPLETO)
  })

  it('el vigente filtra por vigente = true', async () => {
    const { db, visto } = espia([{ id: 'c1' }])
    await getContratoVigente(AMBITO, alcanceTodos(), true, ID, db)
    expect(visto.eq).toContainEqual(['vigente', true])
  })

  it('respetan el alcance igual que el expediente', async () => {
    const { db } = espia([])
    const r = await getContratos(AMBITO, alcancePropio(ID), true, OTRO, db)
    expect(r).toEqual([])
  })
})
