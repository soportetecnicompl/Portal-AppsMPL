import { readFileSync } from 'node:fs'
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
} from './tipos'

describe('tipos de caso', () => {
  it('los tipos y acciones son los de los CHECK de la migración', () => {
    const sql = readFileSync('supabase/migrations/20261022000000_rrhh_casos.sql', 'utf8')
    for (const v of [...TIPOS_CASO, ...ESTADOS_CASO, ...TIPOS_MENSAJE, ...ACCIONES_RASTRO]) {
      expect(sql).toContain(`'${v}'`)
    }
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

  it('semanaDe da el lunes, también cruzando de año', () => {
    expect(semanaDe('2026-10-21')).toBe('2026-10-19')
    expect(semanaDe('2026-10-19')).toBe('2026-10-19')
    expect(semanaDe('2026-10-25')).toBe('2026-10-19')
    expect(semanaDe('2027-01-01')).toBe('2026-12-28')
  })
})
