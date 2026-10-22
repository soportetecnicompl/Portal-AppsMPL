import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { TABLAS_CON_EMPRESA } from '@/lib/empresas/tablas'
import { TIPOS_NOTIFICACION } from './notificaciones'

/**
 * La migración de la campana, leída como texto (se prueba además en Docker). Los comentarios `--` se
 * quitan antes de buscar; ninguna búsqueda depende del fin de línea (CRLF o LF).
 */
const SQL = readFileSync('supabase/migrations/20261018000000_rrhh_notificaciones.sql', 'utf8')
const VERIFICADOR = readFileSync('supabase/migrations/verificar-20261018-notificaciones.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')

const CHECK_DE_TIPO = /rrhh_notificaciones_tipo_check\s+check\s*\(\s*tipo in \(([^)]*)\)/i

function tiposDelCheck(sql: string): string[] | null {
  const check = sql.replace(/--.*$/gm, '').match(CHECK_DE_TIPO)
  return check ? [...check[1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!).sort() : null
}

describe('la migración de rrhh_notificaciones', () => {
  it('el CHECK original tiene los seis tipos de la campana', () => {
    expect(tiposDelCheck(SQL)).toEqual([
      'incapacidad_nueva', 'incapacidad_resuelta', 'solicitud_nueva', 'solicitud_resuelta', 'tramite_nuevo',
      'tramite_resuelto',
    ])
  })

  it('la última migración que recrea el CHECK de tipo tiene TIPOS_NOTIFICACION más los tipos de ramas pendientes', () => {
    // Las migraciones posteriores (permisos guiados, …) recrean el CHECK con todos los tipos: la que
    // vale en la base es la de nombre más alto. Diferencia documentada y ÚNICA: `caso_novedad` es de la
    // migración de casos (20261022, PR #108), que corre antes; en este código aún no existe el tipo.
    const PENDIENTES_DE_OTRA_RAMA = ['caso_novedad']
    const ultima = readdirSync('supabase/migrations')
      .filter((f) => /^\d{14}_.*\.sql$/.test(f))
      .sort()
      .map((f) => tiposDelCheck(readFileSync(`supabase/migrations/${f}`, 'utf8')))
      .filter((t): t is string[] => t !== null)
      .at(-1)
    expect(ultima, 'ninguna migración define el CHECK de tipo').toBeDefined()
    expect(ultima).toEqual([...new Set([...TIPOS_NOTIFICACION, ...PENDIENTES_DE_OTRA_RAMA])].sort())
  })

  it('ni anon ni authenticated reciben nada', () => {
    // También `to service_role, anon` y `to public`.
    expect(codigo).not.toMatch(/grant[^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/i)
  })

  it('el índice único se recrea siempre: una re-corrida repara un índice sin UNIQUE con el mismo nombre', () => {
    expect(codigo).toMatch(/drop index if exists rrhh_notificaciones_una_por_evento;/)
    expect(codigo).toMatch(/create unique index rrhh_notificaciones_una_por_evento\s+on rrhh_notificaciones/)
    expect(codigo).not.toMatch(/create unique index if not exists/i)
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
