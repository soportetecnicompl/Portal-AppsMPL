import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { TABLAS_CON_EMPRESA } from '@/lib/empresas/tablas'

/**
 * La migración de la campana, leída como texto (se prueba además en Docker). Los comentarios `--` se
 * quitan antes de buscar; ninguna búsqueda depende del fin de línea (CRLF o LF).
 */
const SQL = readFileSync('supabase/migrations/20261018000000_rrhh_notificaciones.sql', 'utf8')
const VERIFICADOR = readFileSync('supabase/migrations/verificar-20261018-notificaciones.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')

describe('la migración de rrhh_notificaciones', () => {
  // Se activa en la Task 12, cuando exista TIPOS_NOTIFICACION en lib/rrhh/notificaciones.ts.
  it.todo('los tipos del CHECK son los de TIPOS_NOTIFICACION')

  it('ni anon ni authenticated reciben nada', () => {
    expect(codigo).not.toMatch(/grant[^;]*\bto\s+(anon|authenticated)\b/i)
  })

  it('las funciones son security invoker con search_path fijo', () => {
    const cabeceras = [...codigo.matchAll(/create or replace function([\s\S]*?)as \$\$/gi)].map((m) => m[1]!)
    expect(cabeceras).toHaveLength(2)
    for (const c of cabeceras) {
      expect(c).toMatch(/\bsecurity invoker\b/i)
      expect(c).toMatch(/\bset search_path = public\b/i)
    }
    expect(codigo).not.toMatch(/security definer/i)
  })

  it('el verificador cubre los once chequeos', () => {
    for (let n = 1; n <= 11; n++) {
      expect(VERIFICADOR, `falta el chequeo ${n}`).toMatch(new RegExp(`select ${n}(,| as orden)`))
    }
    expect(VERIFICADOR).not.toMatch(/select 12(,| as orden)/)
  })

  it('rrhh_notificaciones es tabla de tenant', () => {
    expect(TABLAS_CON_EMPRESA).toContain('rrhh_notificaciones')
  })
})
