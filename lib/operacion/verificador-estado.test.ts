import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El verificador único cubre TODAS las migraciones, y no escribe nada.
 *
 * `supabase/migrations/verificar-estado-base.sql` es lo que se pega en el SQL Editor para saber
 * qué migraciones están aplicadas en la nube. Su valor depende de dos cosas que una persona no
 * puede sostener a mano:
 *
 *  1. Que no se quede atrás. Una migración nueva sin renglón en el verificador es una migración
 *     cuyo estado nadie va a poder responder, y nadie se entera hasta que hace falta.
 *  2. Que siga siendo de solo lectura. Es un archivo pensado para correrse en producción a
 *     cualquier hora; el día que alguien le meta un `update` «para arreglar de paso», deja de
 *     poder correrse sin pensarlo, y entonces no se corre.
 *
 * Lo que este test NO puede comprobar es si cada testigo distingue «corrió» de «no corrió». Eso
 * se calibra contra una base de verdad, y está hecho: ver la cabecera del propio .sql.
 */

const DIR = join(process.cwd(), 'supabase', 'migrations')
const VERIFICADOR = 'verificar-estado-base.sql'

/** Los archivos que la CLI aplica como migración: el mismo criterio que usa scripts/pruebas/db.mjs. */
function migraciones(): string[] {
  return readdirSync(DIR)
    .filter(f => /^\d+_.+\.sql$/.test(f) && !esCopiaDeConflicto(f))
    .sort()
}

const sql = readFileSync(join(DIR, VERIFICADOR), 'utf8')

/** Sin comentarios: lo que un comentario nombre no es un renglón del verificador. */
const soloCodigo = sql
  .split('\n')
  .filter(l => !/^\s*--/.test(l))
  .join('\n')

describe('el verificador único', () => {
  it('encuentra migraciones de verdad', () => {
    // Sin esto, todo lo de abajo pasaría por vacío si cambiara el nombre del directorio.
    expect(migraciones().length).toBeGreaterThan(50)
  })

  it('tiene un renglón por cada migración, y ninguno de más', () => {
    const nombradas = new Set(soloCodigo.match(/\d+_[a-z0-9_]+\.sql/g) ?? [])
    const esperadas = new Set(migraciones())

    const faltan = [...esperadas].filter(m => !nombradas.has(m)).sort()
    expect(
      faltan,
      `estas migraciones no tienen renglón en ${VERIFICADOR}:\n${faltan.join('\n')}\n\n` +
        `Sin renglón, nadie puede decir si están aplicadas en la nube. Agregá un testigo que ` +
        `distinga «corrió» de «no corrió» —no alcanza con nombrar un objeto que la migración ` +
        `toca: tiene que ser uno que ANTES no estaba— y recalibralo contra una base con todas ` +
        `las migraciones aplicadas. El procedimiento está en la cabecera del .sql.`,
    ).toEqual([])

    const sobran = [...nombradas].filter(m => !esperadas.has(m)).sort()
    expect(sobran, `${VERIFICADOR} nombra migraciones que ya no existen:\n${sobran.join('\n')}`).toEqual([])
  })

  it('no escribe: ni un insert, ni un update, ni un create, ni un alter, ni un drop', () => {
    // `execute` sí aparece: la parte de datos arma consultas dinámicas. Lo que se prohíbe es que
    // esas consultas, o el resto del archivo, modifiquen algo.
    const prohibidas = ['insert into', 'update ', 'delete from', 'create table', 'create index',
      'create or replace function', 'alter table', 'drop ', 'truncate', 'grant ', 'revoke ']
    const halladas = prohibidas.filter(p => soloCodigo.toLowerCase().includes(p))
    expect(
      halladas,
      `${VERIFICADOR} tiene que poder correrse en producción a cualquier hora sin pensarlo. ` +
        `Encontré: ${halladas.join(', ')}`,
    ).toEqual([])
  })

  it('la parte de datos atrapa la tabla que no existe', () => {
    // Si una tabla de la parte 2 no existe —que es justo el caso que se investiga— sin este
    // manejo de excepción la sentencia aborta y el verificador no devuelve NADA: silencio que
    // se lee como limpieza.
    expect(soloCodigo).toContain('undefined_table')
  })

  it('la parte estructural no consulta ninguna tabla del proyecto', () => {
    // Un `from <tabla>` sobre una tabla que no existe aborta la sentencia entera. La parte 1
    // solo puede mirar catálogos.
    const parte1 = soloCodigo.split('do $$')[0]!
    const tablas = (parte1.match(/\bfrom\s+(\w+)/gi) ?? [])
      .map(m => m.split(/\s+/)[1]!.toLowerCase())
      .filter(t => !t.startsWith('pg_') && !['information_schema', 't'].includes(t))
    expect(
      [...new Set(tablas)],
      'la parte estructural solo puede leer catálogos (pg_*, information_schema): ' +
        'cualquier otra tabla aborta la consulta si no existe.',
    ).toEqual([])
  })
})
