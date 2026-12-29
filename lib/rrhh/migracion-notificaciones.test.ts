import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { TABLAS_CON_EMPRESA } from '@/lib/empresas/tablas'
import { TIPOS_NOTIFICACION } from './notificaciones'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * La migración de la campana, leída como texto (se prueba además en Docker). Los comentarios `--` se
 * quitan antes de buscar; ninguna búsqueda depende del fin de línea (CRLF o LF).
 */
const SQL = readFileSync('supabase/migrations/20261018000000_rrhh_notificaciones.sql', 'utf8')
const VERIFICADOR = readFileSync('supabase/migrations/verificar-20261018-notificaciones.sql', 'utf8')
const codigo = SQL.replace(/--.*$/gm, '')
/** La migración de Casos (C3), que recreó el CHECK para sumar `caso_novedad`. Ya no es la última. */
const CASOS = readFileSync('supabase/migrations/20261022000000_rrhh_casos.sql', 'utf8').replace(/--.*$/gm, '')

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

  it('la última migración que recrea el CHECK de tipo tiene exactamente TIPOS_NOTIFICACION', () => {
    // Cada migración que suma un tipo recrea el CHECK entero: la que vale en la base es la de nombre
    // más alto (hoy la de la alerta a la jefatura, 20261229000002, con los 13 tipos).
    const ultima = readdirSync('supabase/migrations')
      // Ver lib/copias-de-conflicto.ts. Acá importa el orden, no solo el conteo: una copia
      // `2026…_x-NEFI-PC.sql` pasa el patrón de arriba y puede quedar última al ordenar, y
      // entonces el CHECK que esta prueba da por vigente sería el de una copia vieja.
      .filter((f) => /^\d{14}_.*\.sql$/.test(f) && !esCopiaDeConflicto(f))
      .sort()
      .map((f) => tiposDelCheck(readFileSync(`supabase/migrations/${f}`, 'utf8')))
      .filter((t): t is string[] => t !== null)
      .at(-1)
    expect(ultima, 'ninguna migración define el CHECK de tipo').toBeDefined()
    expect(ultima).toEqual([...TIPOS_NOTIFICACION].sort())
  })

  it('la migración de casos recrea el CHECK con caso_novedad', () => {
    expect(CASOS).toMatch(/alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;/)
    expect(CASOS).toMatch(/alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check \(/)
    // Los seis de 20261018 siguen, más el de casos. No es la última que recrea el CHECK: sus tipos son
    // un subconjunto de TIPOS_NOTIFICACION, no la lista entera.
    const deCasos = tiposDelCheck(CASOS)
    expect(deCasos).toEqual([...tiposDelCheck(codigo)!, 'caso_novedad'].sort())
    for (const t of deCasos!) expect(TIPOS_NOTIFICACION).toContain(t)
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
