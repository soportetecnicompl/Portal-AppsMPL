import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * La migración incremental del documento huérfano, leída como texto (se prueba además en Docker).
 * Los comentarios `--` se quitan antes de buscar.
 */
const SQL = readFileSync('supabase/migrations/20261016000000_rrhh_tramites_documento_huerfano.sql', 'utf8')
const VERIFICADOR = readFileSync('supabase/migrations/verificar-20261016-tramites.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')

describe('la migración del documento huérfano', () => {
  it('es una sola transacción', () => {
    expect(codigo.trim().startsWith('begin;')).toBe(true)
    expect(codigo.trim().endsWith('commit;')).toBe(true)
  })

  it('reemplaza solo la función del guard de borrado, sin grants ni triggers nuevos', () => {
    expect(codigo).toMatch(/create or replace function rrhh_documentos_tramite_no_borrar\(\)/)
    expect(codigo).not.toMatch(/\bgrant\b/)
    expect(codigo).not.toMatch(/create trigger/)
    expect(codigo).not.toMatch(/security definer/)
    expect(codigo).toMatch(/language plpgsql\s+set search_path = public/)
  })

  it('solo se borra el huérfano: constancia, trámite resuelto y documento distinto del emitido', () => {
    const m = codigo.match(/create or replace function rrhh_documentos_tramite_no_borrar\(\)([\s\S]*?)\$\$;/)
    expect(m).not.toBeNull()
    const f = m![1]!
    expect(f).toMatch(/exists \(select 1 from employees e where e\.id = old\.employee_id\)/)
    expect(f).toMatch(/t\.id = old\.tramite_id and t\.estado <> 'pendiente'/)
    expect(f).toMatch(/t\.tipo in \('constancia_sin_sueldo', 'constancia_con_sueldo'\)/)
    expect(f).toMatch(/t\.documento_id is distinct from old\.id/)
    expect(f).toContain("raise exception 'El documento de un trámite resuelto no se borra'")
  })

  it('el verificador comprueba el cuerpo, security definer, search_path y el trigger', () => {
    const l = VERIFICADOR.split(/\r?\n/)
    expect(l.some((x) => /prosecdef/.test(x))).toBe(true)
    expect(VERIFICADOR).toMatch(/search_path=public/)
    expect(VERIFICADOR).toMatch(/t\.documento_id is distinct from old\.id/)
    expect(VERIFICADOR).toMatch(/tgtype = 11/)
    expect(VERIFICADOR).toMatch(/tgfoid/)
  })
})
