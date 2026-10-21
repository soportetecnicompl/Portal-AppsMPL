import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  ACCIONES_RASTRO,
  ESTADOS_CASO,
  ESTADO_CASO_META,
  TIPOS_CASO,
  TIPOS_MENSAJE,
  TIPO_CASO_META,
  siguienteEstado,
  semanaDe,
  type EstadoCaso,
} from './tipos'

const sql = readFileSync(
  fileURLToPath(new URL('../../../supabase/migrations/20261022000000_rrhh_casos.sql', import.meta.url)),
  'utf8',
)

/** Conjunto exacto de valores del CHECK `<nombre> check (col in (...))`. */
function valoresDelCheck(nombre: string): string[] {
  const m = new RegExp(`${nombre}\\s+check\\s*\\(\\s*\\w+\\s+in\\s*\\(([^)]*)\\)`).exec(sql)
  if (!m) throw new Error(`No encontré el CHECK ${nombre} en la migración`)
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}

describe('tipos de caso', () => {
  it('cada lista es el conjunto exacto de su CHECK en la migración', () => {
    const igual = (a: readonly string[], b: string[]) => expect([...a].sort()).toEqual([...b].sort())
    igual(TIPOS_CASO, valoresDelCheck('rrhh_casos_tipo_check'))
    igual(ESTADOS_CASO, valoresDelCheck('rrhh_casos_estado_check'))
    igual(TIPOS_MENSAJE, valoresDelCheck('rrhh_caso_mensajes_tipo_check'))
    igual(ACCIONES_RASTRO, valoresDelCheck('rrhh_caso_accesos_accion_check'))
  })

  it('las etiquetas son las acordadas', () => {
    expect(TIPO_CASO_META.conflicto.label).toBe('Conflicto entre personas')
    expect(ESTADO_CASO_META.en_atencion.label).toBe('En atención')
    expect(Object.keys(TIPO_CASO_META)).toEqual([...TIPOS_CASO])
    expect(Object.keys(ESTADO_CASO_META)).toEqual([...ESTADOS_CASO])
  })

  it('el estado solo avanza', () => {
    expect(siguienteEstado('nuevo')).toBe('en_atencion')
    expect(siguienteEstado('en_atencion')).toBe('resuelto')
    expect(siguienteEstado('resuelto')).toBe('archivado')
    expect(siguienteEstado('archivado')).toBeNull()
  })

  it('un estado fuera del dominio no tiene siguiente', () => {
    expect(siguienteEstado('inventado' as EstadoCaso)).toBeNull()
  })

  it('semanaDe da el lunes, también cruzando de año', () => {
    expect(semanaDe('2026-10-21')).toBe('2026-10-19')
    expect(semanaDe('2026-10-19')).toBe('2026-10-19')
    expect(semanaDe('2026-10-25')).toBe('2026-10-19')
    expect(semanaDe('2027-01-01')).toBe('2026-12-28')
  })

  it('semanaDe rechaza formatos raros y fechas que no existen', () => {
    for (const malo of ['', '2026-2-3', '2026-10-21T00:00', '21/10/2026', '2026-02-30', '2026-13-01', '2026-00-10']) {
      expect(() => semanaDe(malo)).toThrow(/fecha/i)
    }
  })
})
