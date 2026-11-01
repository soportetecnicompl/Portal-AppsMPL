import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * La migración incremental de la ausencia huérfana, leída como texto (se prueba además en Docker).
 * Los comentarios `--` se quitan antes de buscar.
 */
const SQL = readFileSync('supabase/migrations/20261017000000_rrhh_tramites_ausencia_huerfana.sql', 'utf8')
const VERIFICADOR = readFileSync('supabase/migrations/verificar-20261017-tramites.sql', 'utf8')
const ORIGINAL = readFileSync('supabase/migrations/20261015000000_rrhh_tramites.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')

describe('la migración de la ausencia huérfana', () => {
  it('es una sola transacción', () => {
    expect(codigo.trim().startsWith('begin;')).toBe(true)
    expect(codigo.trim().endsWith('commit;')).toBe(true)
  })

  it('reemplaza solo la función del guard de borrado, sin grants ni triggers nuevos', () => {
    expect(codigo).toMatch(/create or replace function rrhh_ausencias_tramite_no_borrar\(\)/)
    expect(codigo.match(/create or replace function/g)).toHaveLength(1)
    expect(codigo).not.toMatch(/\bgrant\b/)
    expect(codigo).not.toMatch(/create trigger/)
    expect(codigo).not.toMatch(/security definer/)
    expect(codigo).toMatch(/language plpgsql\s+set search_path = public/)
  })

  it('solo las ausencias de un trámite APROBADO se protegen, con el mismo mensaje y la misma salida de la cascada', () => {
    const m = codigo.match(/create or replace function rrhh_ausencias_tramite_no_borrar\(\)([\s\S]*?)\$\$;/)
    expect(m).not.toBeNull()
    const f = m![1]!
    expect(f).toMatch(/exists \(select 1 from employees e where e\.id = old\.employee_id\)/)
    expect(f).toMatch(/t\.id = old\.tramite_id and t\.estado = 'aprobada'/)
    expect(f).not.toMatch(/<> 'pendiente'/)
    expect(f).toContain("raise exception 'La ausencia de un trámite resuelto no se borra'")
    // El mensaje es el de la migración original: las pruebas de aquella lo leen.
    expect(ORIGINAL).toContain("raise exception 'La ausencia de un trámite resuelto no se borra'")
  })

  it('el verificador comprueba el cuerpo, security definer, search_path y el trigger', () => {
    expect(VERIFICADOR.split(/\r?\n/).some((x) => /prosecdef/.test(x))).toBe(true)
    expect(VERIFICADOR).toMatch(/search_path=public/)
    expect(VERIFICADOR).toMatch(/t\.estado = 'aprobada'/)
    expect(VERIFICADOR).toMatch(/tgtype = 11/)
    expect(VERIFICADOR).toMatch(/tgfoid/)
    expect(VERIFICADOR).toMatch(/rrhh_ausencias_tramite_no_borrar/)
  })
})
