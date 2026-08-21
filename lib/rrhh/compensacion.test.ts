import { describe, it, expect } from 'vitest'
import {
  CAMPOS_COMPENSACION,
  COLUMNAS_CONTRATO_BASE, COLUMNAS_CONTRATO_COMPLETO,
  COLUMNAS_EXPEDIENTE_BASE, COLUMNAS_EXPEDIENTE_COMPLETO,
  COLUMNAS_MOVIMIENTO_BASE, COLUMNAS_MOVIMIENTO_COMPLETO,
  COLUMNAS_PUESTO_BASE, COLUMNAS_PUESTO_COMPLETO,
  columnasContrato, columnasExpediente, columnasMovimiento, columnasPuesto,
} from './compensacion'

const partir = (s: string) => s.split(',').map(c => c.trim()).filter(Boolean)

/**
 * Es el test más importante del incremento.
 *
 * Si una columna de compensación se cuela en una lista "base", el salario viaja al cliente de
 * alguien que no tiene permiso para verlo — y NO habría ningún error: la interfaz simplemente no
 * lo mostraría, y el dato estaría en el payload de quien abra las herramientas del navegador.
 * Ese es exactamente el fallo silencioso que este archivo existe para hacer imposible.
 */
describe('el cortafuegos de compensación', () => {
  const BASES = {
    expediente: COLUMNAS_EXPEDIENTE_BASE,
    contrato: COLUMNAS_CONTRATO_BASE,
    movimiento: COLUMNAS_MOVIMIENTO_BASE,
    puesto: COLUMNAS_PUESTO_BASE,
  }
  const COMPLETAS = {
    expediente: COLUMNAS_EXPEDIENTE_COMPLETO,
    contrato: COLUMNAS_CONTRATO_COMPLETO,
    movimiento: COLUMNAS_MOVIMIENTO_COMPLETO,
    puesto: COLUMNAS_PUESTO_COMPLETO,
  }

  it('ninguna lista base contiene una columna de compensación', () => {
    for (const [tabla, lista] of Object.entries(BASES)) {
      for (const columna of partir(lista)) {
        expect(CAMPOS_COMPENSACION, `"${columna}" está en la lista base de ${tabla}`)
          .not.toContain(columna)
      }
    }
  })

  it('cada lista completa es su base más solo columnas de compensación', () => {
    for (const tabla of Object.keys(BASES) as (keyof typeof BASES)[]) {
      const base = partir(BASES[tabla])
      const extra = partir(COMPLETAS[tabla]).filter(c => !base.includes(c))
      expect(extra.length, `${tabla} no agrega ninguna columna al pedir compensación`).toBeGreaterThan(0)
      for (const c of extra) {
        expect(CAMPOS_COMPENSACION, `"${c}" es un extra de ${tabla} que no es compensación`).toContain(c)
      }
    }
  })

  it('cada lista completa contiene toda su base: pedir compensación no pierde columnas', () => {
    for (const tabla of Object.keys(BASES) as (keyof typeof BASES)[]) {
      for (const c of partir(BASES[tabla])) {
        expect(partir(COMPLETAS[tabla]), `${tabla} pierde "${c}"`).toContain(c)
      }
    }
  })

  it('las cuatro parejas de compensación del plan están cubiertas', () => {
    expect([...CAMPOS_COMPENSACION].sort()).toEqual([
      'banco', 'cuenta_bancaria',
      'moneda',
      'salario_anterior', 'salario_base', 'salario_max', 'salario_min', 'salario_nuevo',
    ])
  })
})

describe('las funciones que eligen la lista', () => {
  it('sin el permiso devuelven la lista base', () => {
    expect(columnasExpediente(false)).toBe(COLUMNAS_EXPEDIENTE_BASE)
    expect(columnasContrato(false)).toBe(COLUMNAS_CONTRATO_BASE)
    expect(columnasMovimiento(false)).toBe(COLUMNAS_MOVIMIENTO_BASE)
    expect(columnasPuesto(false)).toBe(COLUMNAS_PUESTO_BASE)
  })

  it('con el permiso devuelven la lista completa', () => {
    expect(columnasExpediente(true)).toBe(COLUMNAS_EXPEDIENTE_COMPLETO)
    expect(columnasContrato(true)).toBe(COLUMNAS_CONTRATO_COMPLETO)
    expect(columnasMovimiento(true)).toBe(COLUMNAS_MOVIMIENTO_COMPLETO)
    expect(columnasPuesto(true)).toBe(COLUMNAS_PUESTO_COMPLETO)
  })

  /**
   * El default seguro. Si un llamador pasa un `undefined` que TypeScript no atrapó (una lectura
   * de una fila de portal_roles donde la columna todavía no existe, por ejemplo), la respuesta
   * tiene que ser la lista base y no la completa. Fail-closed, no fail-open.
   */
  it('cualquier valor que no sea exactamente true cae en la lista base', () => {
    for (const valor of [undefined, null, 0, '', 'true', 1]) {
      expect(columnasExpediente(valor as unknown as boolean), `valor: ${String(valor)}`)
        .toBe(COLUMNAS_EXPEDIENTE_BASE)
    }
  })
})
