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

  it('es UNA sola consulta, sin NOTICE ni resultados sueltos', () => {
    // El SQL Editor de Supabase muestra el resultado del ÚLTIMO select y no muestra los NOTICE.
    // La primera versión de este archivo tenía tres partes —una tabla, un aviso suelto y un
    // bloque `do $$` que escribía NOTICEs— y en psql se veían las tres; en el editor real se veía
    // UNA LÍNEA de 62 migraciones. Un verificador que en su entorno de verdad contesta otra cosa
    // no sirve, por más calibrado que esté.
    expect(soloCodigo, 'un bloque do $$ escribe NOTICEs que el SQL Editor no muestra').not.toContain('do $$')
    expect(soloCodigo, 'raise notice no se ve en el SQL Editor').not.toMatch(/raise\s+notice/i)
    const selects = (soloCodigo.match(/^\s*select\b/gim) ?? []).length
    expect(selects, 'tiene que haber un solo select de nivel superior').toBe(1)
    expect((soloCodigo.match(/;/g) ?? []).length, 'una sola sentencia, un solo punto y coma').toBe(1)
  })

  it('ninguna tabla del proyecto se consulta de frente', () => {
    // Un `from <tabla>` sobre una tabla que no existe aborta la consulta ENTERA al planificarla,
    // y no devuelve nada: silencio que se lee como limpieza. Las seis migraciones que solo
    // siembran datos pasan por `query_to_xml`, que recibe la consulta como texto —así no se
    // planifica— y por un `case` que impide incluso evaluarla si la tabla no está.
    const sinDinamicas = soloCodigo.replace(/query_to_xml\('[^']*(?:''[^']*)*'/g, "query_to_xml(''")
    const tablas = (sinDinamicas.match(/\bfrom\s+(\w+)/gi) ?? [])
      .map(m => m.split(/\s+/)[1]!.toLowerCase())
      .filter(t => !t.startsWith('pg_') && !['information_schema', 't'].includes(t))
    expect(
      [...new Set(tablas)],
      'solo se pueden leer catálogos (pg_*, information_schema) de frente.',
    ).toEqual([])
  })

  it('ningún testigo se conforma con «>= 0», que para un conteo es verdadero siempre', () => {
    // El testigo de `20260903000005` decía «la tabla de movimientos existe y se puede leer (>= 0)»
    // y por lo tanto decía CORRIO corriera o no corriera la migración: `count(*) >= 0` no puede ser
    // falso. Un testigo así no es un testigo flojo, es ninguno — y el registro de migraciones se
    // llena copiando lo que este archivo dice, así que esa fila se venía anotando como «corrió»
    // sin que nadie hubiera comprobado nada.
    //
    // No hay `count(*) >= 0` legítimo: si lo único que se quiere saber es que la tabla está, eso
    // lo contesta `to_regclass` sin consulta dinámica. La cabecera lo dice en prosa; esto lo
    // sostiene.
    const tautologias = soloCodigo
      .split('\n')
      .filter(l => /\)\s*>=\s*0\)/.test(l))
      .map(l => l.match(/\('([\w.-]+\.sql)'/)?.[1] ?? l.trim().slice(0, 70))
    expect(
      tautologias,
      `estos testigos comparan un conteo con «>= 0», que es verdadero siempre:\n` +
        `${tautologias.join('\n')}\n\n` +
        `Un testigo que no puede dar FALTA dice CORRIO sobre una base donde la migración no corrió.`,
    ).toEqual([])
  })

  it('cada consulta dinámica va guardada por un to_regclass POR CADA tabla que lee', () => {
    // Sin el `case`, `query_to_xml` se evalúa igual y revienta si la tabla no existe: la consulta
    // ENTERA aborta y el verificador no devuelve nada, que es el modo de fallo que este archivo
    // existe para no tener.
    //
    // Antes esto contaba guardas contra `query_to_xml`, uno a uno. Alcanzaba mientras cada
    // consulta dinámica leyera UNA tabla; el testigo de `20260903000005` lee dos —`rrhh_movimientos`
    // y `employees`, porque la reparación se comprueba por los uuid que resuelven contra el
    // padrón— y con el conteo viejo bastaba con guardar una de las dos para quedar en verde,
    // justo en la fila que tiene dos formas de abortar.
    const filas = soloCodigo.split('\n').filter(l => l.includes('query_to_xml'))
    expect(filas.length, 'no se encontró ninguna consulta dinámica').toBeGreaterThan(5)

    const desguarnecidas: string[] = []
    for (const fila of filas) {
      const guardadas = [...fila.matchAll(/to_regclass\('public\.(\w+)'\)/g)].map(m => m[1])
      const consulta = fila.match(/query_to_xml\('((?:[^']|'')*)'/)?.[1] ?? ''
      const leidas = [...new Set([...consulta.matchAll(/\b(?:from|join)\s+(\w+)/gi)].map(m => m[1]!))]
      const migracion = fila.match(/\('([\w.-]+\.sql)'/)?.[1] ?? fila.slice(0, 60)
      for (const t of leidas) if (!guardadas.includes(t)) desguarnecidas.push(`${migracion}: lee ${t}`)
    }
    expect(
      desguarnecidas,
      `estas consultas dinámicas leen una tabla que su \`case\` no comprueba con to_regclass:\n` +
        `${desguarnecidas.join('\n')}\n\n` +
        `Si esa tabla no existe, query_to_xml aborta la consulta entera y el verificador devuelve ` +
        `cero filas en vez de 68: silencio que se lee como «no hay nada que ver».`,
    ).toEqual([])
  })
})
