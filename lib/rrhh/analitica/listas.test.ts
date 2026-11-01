import { describe, it, expect } from 'vitest'
import { LISTAS } from './listas'
import { COLUMNAS_PROHIBIDAS } from './columnas'
import { PESTANAS } from './parametros'

const CLAVES = ['plantilla', 'altas', 'bajas', 'incompletos', 'ausencias', 'incapacidades', 'fueraHoy', 'saldos', 'contratos', 'evaluaciones', 'procesos'] as const

describe('LISTAS', () => {
  it('define las once listas, cada una con hoja, título y columnas', () => {
    expect(Object.keys(LISTAS).sort()).toEqual([...CLAVES].sort())
    for (const k of CLAVES) {
      expect(LISTAS[k].hoja.length).toBeGreaterThan(0)
      expect(LISTAS[k].hoja.length).toBeLessThanOrEqual(31)
      expect(LISTAS[k].columnas(false).length).toBeGreaterThan(1)
    }
  })
  it('los nombres de hoja no se repiten y no llevan caracteres que Excel rechaza', () => {
    const hojas = CLAVES.map(k => LISTAS[k].hoja)
    expect(new Set(hojas).size).toBe(hojas.length)
    for (const h of hojas) expect(h).not.toMatch(/[\\/?*[\]:]/)
  })
  it('toda lista empieza por la columna Nombre', () => {
    for (const k of CLAVES) expect(LISTAS[k].columnas(false)[0]!.encabezado).toBe('Nombre')
  })
  it('la columna Empresa solo existe en el consolidado, en las listas que la tienen', () => {
    for (const k of ['plantilla', 'altas', 'bajas'] as const) {
      expect(LISTAS[k].columnas(false).map(c => c.encabezado)).not.toContain('Empresa')
      expect(LISTAS[k].columnas(true).map(c => c.encabezado)).toContain('Empresa')
    }
  })
  it('ningún encabezado habla de salario, diagnóstico, médico ni correo', () => {
    for (const k of CLAVES) for (const consolidado of [false, true]) {
      for (const c of LISTAS[k].columnas(consolidado)) {
        const e = c.encabezado.toLowerCase()
        for (const p of [...COLUMNAS_PROHIBIDAS, 'correo', 'email']) expect(e).not.toContain(p)
      }
    }
  })
  it('las columnas calculan su valor de una fila (altas)', () => {
    const fila = { id: 'p1', nombre: 'Ana Pérez', departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', empresa: 'MPL', tipoContrato: 'permanente', ingreso: '2026-03-05' }
    const valores = LISTAS.altas.columnas(false).map(c => c.valor(fila))
    expect(valores[0]).toBe('Ana Pérez')
    expect(valores).toContain('2026-03-05')
    expect(valores).toContain('Permanente')
  })
  it('ausencias cuenta días e incapacidades cuenta casos; las demás no declaran unidad (personas)', () => {
    expect(LISTAS.ausencias.unidad).toEqual(['día', 'días'])
    expect(LISTAS.incapacidades.unidad).toEqual(['caso', 'casos'])
    for (const k of CLAVES.filter(k => k !== 'ausencias' && k !== 'incapacidades')) expect(LISTAS[k].unidad).toBeUndefined()
  })
  it('hay una pestaña por cada grupo de listas', () => {
    expect(PESTANAS).toHaveLength(4)
  })
})
