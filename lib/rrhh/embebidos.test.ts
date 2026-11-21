import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * Los recursos EMBEBIDOS de PostgREST, verificados contra las llaves foráneas de las migraciones.
 *
 * ── El fallo que este test existe para no repetir ──
 * El directorio se escribió con `departamento:rrhh_departamentos(nombre)` y NUNCA cargó. Entre
 * `employees` y `rrhh_departamentos` hay DOS llaves foráneas —`employees.departamento_id` va hacia
 * el departamento y `rrhh_departamentos.jefe_id` vuelve hacia la persona— así que PostgREST no
 * puede decidir por cuál embeber y rechaza la consulta entera con PGRST201.
 *
 * Lo que hace peligroso ese error es que NO se ve al escribir: compila, los tipos cuadran, los
 * tests del módulo puro pasan, la migración se aplica limpia. Sólo se descubre abriendo la
 * pantalla contra una base real — y si nadie la abre, se despliega rota.
 *
 * ── Por qué se lee de las MIGRACIONES ──
 * Es lo que corre en CI sin credenciales, el mismo criterio de `esquema.test.ts`. La ambigüedad es
 * una propiedad del par de tablas, así que no hace falta saber qué consulta la produce: si un par
 * tiene más de una FK, embeberlo sin desambiguar está mal en cualquier parte.
 *
 * ── La salida cuando falla ──
 * Se desambigua nombrando la constraint (`tabla!nombre_de_la_fk(...)`) o, como en el directorio,
 * leyendo el catálogo aparte y cruzando en memoria. Lo segundo no depende de un nombre que
 * Postgres generó solo y que ninguna migración escribe.
 */

const DIR_MIGRACIONES = 'supabase/migrations'
const DIR_FUENTE = 'lib'

/** Un par de tablas, siempre en el mismo orden, para poder contar sin duplicar. */
function par(a: string, b: string): string {
  return [a, b].sort().join('|')
}

/**
 * Cuántas llaves foráneas conectan cada par de tablas, según las migraciones.
 *
 * Cubre las dos formas que usa este repo: `columna tipo references otra(...)` dentro de un
 * `create table`, y `add column ... references otra(...)` en un `alter table`.
 */
function fksPorPar(): Map<string, string[]> {
  const cuenta = new Map<string, string[]>()

  // El filtro de copias va acá y no después: una `..._tablas-NEFI-PC.sql` duplicaría las
  // llaves foráneas de su original y el grafo saldría con pares ambiguos inventados.
  const archivos = readdirSync(DIR_MIGRACIONES)
    .filter(f => f.endsWith('.sql') && !esCopiaDeConflicto(f))
    .sort()

  for (const archivo of archivos) {
    const sql = readFileSync(join(DIR_MIGRACIONES, archivo), 'utf8')
      // Los comentarios de este repo son largos y mencionan tablas: contarlos daría FKs falsas.
      .replace(/--[^\n]*/g, '')

    // `create table [if not exists] X ( ... );`
    for (const bloque of sql.matchAll(
      /create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_]+)\s*\(([\s\S]*?)\n\);/gi,
    )) {
      const tabla = bloque[1]!.toLowerCase()
      for (const fk of bloque[2]!.matchAll(/references\s+([a-z_]+)\s*\(/gi)) {
        agregar(cuenta, tabla, fk[1]!.toLowerCase(), archivo)
      }
    }

    // `alter table X add column ... references Y(...)`
    for (const bloque of sql.matchAll(/alter\s+table\s+(?:only\s+)?([a-z_]+)\b([^;]*);/gi)) {
      const tabla = bloque[1]!.toLowerCase()
      for (const fk of bloque[2]!.matchAll(/references\s+([a-z_]+)\s*\(/gi)) {
        agregar(cuenta, tabla, fk[1]!.toLowerCase(), archivo)
      }
    }
  }

  return cuenta
}

function agregar(cuenta: Map<string, string[]>, a: string, b: string, archivo: string) {
  if (a === b) return // una FK a la misma tabla no crea ambigüedad entre dos tablas
  const clave = par(a, b)
  const ya = cuenta.get(clave)
  if (ya) ya.push(archivo)
  else cuenta.set(clave, [archivo])
}

/**
 * El código sin comentarios.
 *
 * No es un detalle: la primera corrida de este test falló sobre el archivo YA ARREGLADO, porque el
 * comentario que explica el error citaba el embebido ambiguo como ejemplo. Un test estructural que
 * lee comentarios mide lo que el código dice de sí mismo, no lo que hace.
 */
function sinComentarios(codigo: string): string {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')
}

/**
 * Todos los `.ts` de lib, menos los tests.
 *
 * ── Cómo comprobar que el filtro de copias de conflicto sigue sirviendo ──
 * Un filtro que no filtra nada se ve igual que uno que filtra bien: las dos veces sale verde.
 * Para distinguirlos hace falta un archivo con veneno, no uno vacío (un `.ts` vacío pasa esta
 * prueba con filtro y sin filtro, así que verificar con `touch` no verifica nada):
 *
 *   1. Crear `lib/rrhh/zzz-NEFI-PC.ts` con `sb.from('employees').select('id, d:rrhh_departamentos(nombre)')`
 *      — ese par tiene dos llaves foráneas, y es justo el que da PGRST201.
 *   2. `npx vitest run lib/rrhh/embebidos.test.ts` → tiene que salir VERDE: el filtro lo saltea.
 *   3. Apagar la línea de `esCopiaDeConflicto` de abajo y correr otra vez → tiene que salir ROJA,
 *      nombrando el archivo. Si sale verde, el veneno no era veneno y la comprobación no vale.
 *   4. Volver a poner la línea y borrar el archivo.
 *
 * Corrido así el 2026-11-20: verde con filtro (7 de 7), roja sin filtro (1 de 7).
 */
function fuentes(dir = DIR_FUENTE): string[] {
  return readdirSync(dir).flatMap(entrada => {
    // Ver lib/copias-de-conflicto.ts. Acá es donde más duele: una copia de OneDrive de un
    // archivo que YA tenía un embebido ambiguo —o uno viejo, de antes de arreglarlo— se
    // denunciaría como si fuera código vivo. Va antes de la rama de directorios porque una
    // carpeta copiada también se recorrería entera.
    if (esCopiaDeConflicto(entrada)) return []
    const ruta = join(dir, entrada)
    if (statSync(ruta).isDirectory()) return fuentes(ruta)
    if (!ruta.endsWith('.ts') || ruta.endsWith('.test.ts')) return []
    return [ruta]
  })
}

/**
 * Los embebidos de un archivo: `alias:tabla(` dentro de una cadena de select.
 *
 * El `!` del desambiguador se detecta aparte: `tabla!constraint(` es un embebido explícito y por
 * lo tanto correcto aunque el par sea ambiguo.
 */
function embebidos(codigo: string): { tabla: string; desambiguado: boolean }[] {
  const encontrados: { tabla: string; desambiguado: boolean }[] = []
  for (const m of codigo.matchAll(/[a-z_]+:([a-z_]+)(!\s*[a-z_]+)?\s*\(/gi)) {
    encontrados.push({ tabla: m[1]!.toLowerCase(), desambiguado: m[2] !== undefined })
  }
  return encontrados
}

describe('los recursos embebidos de PostgREST', () => {
  const cuenta = fksPorPar()
  const archivos = fuentes()

  /** Si el lector no encuentra nada, los tests de abajo pasarían por vacíos y no por correctos. */
  it('el lector encuentra de verdad las llaves foráneas de las migraciones', () => {
    expect(cuenta.size).toBeGreaterThan(10)
    // La que motivó todo esto: employees ↔ rrhh_departamentos tiene dos.
    expect(cuenta.get(par('employees', 'rrhh_departamentos'))).toHaveLength(2)
    // Y una que tiene una sola, para que el conteo no esté inflando todo.
    expect(cuenta.get(par('employees', 'rrhh_puestos'))).toHaveLength(1)
  })

  it('el lector encuentra de verdad los embebidos del código', () => {
    const total = archivos.reduce(
      (n, a) => n + embebidos(sinComentarios(readFileSync(a, 'utf8'))).length, 0,
    )
    expect(total).toBeGreaterThan(5)
  })

  /**
   * ── El detector, probado aparte ──
   * El test de abajo afirma que HOY no hay infractores, así que apagar el detector lo dejaría
   * pasando por vacío. Estos dos casos sintéticos verifican que sabe encontrar uno cuando existe y
   * que no inventa donde no lo hay — sin depender del estado del repositorio.
   */
  describe('el detector', () => {
    const dos = new Map([[par('a', 'b'), ['m1.sql', 'm2.sql']]])

    it('encuentra un embebido ambiguo', () => {
      expect(ambiguos("sb.from('a').select('x:b(nombre)')", dos, 'prueba.ts')).toHaveLength(1)
    })

    it('no marca un par con una sola llave foránea', () => {
      const una = new Map([[par('a', 'b'), ['m1.sql']]])
      expect(ambiguos("sb.from('a').select('x:b(nombre)')", una, 'prueba.ts')).toEqual([])
    })

    /** `tabla!constraint(...)` dice explícitamente por cuál FK embeber: eso sí es correcto. */
    it('acepta un embebido desambiguado con el nombre de la constraint', () => {
      expect(ambiguos("sb.from('a').select('x:b!a_b_fkey(nombre)')", dos, 'prueba.ts')).toEqual([])
    })

    it('no marca un embebido de una tabla que el archivo no consulta', () => {
      expect(ambiguos("sb.from('z').select('x:b(nombre)')", dos, 'prueba.ts')).toEqual([])
    })
  })

  it('ningún embebido usa un par de tablas con más de una llave foránea', () => {
    const problemas = archivos.flatMap(archivo =>
      ambiguos(sinComentarios(readFileSync(archivo, 'utf8')), cuenta, archivo),
    )
    expect(problemas, problemas.join('\n')).toEqual([])
  })
})

/**
 * Los embebidos ambiguos de un archivo.
 *
 * La ambigüedad es del PAR de tablas, así que basta con cruzar cada `.from()` del archivo contra
 * cada embebido: no hace falta reconstruir qué select pertenece a qué consulta, y el resultado no
 * depende de que la cadena de columnas esté escrita en línea o en una constante.
 */
function ambiguos(
  codigo: string,
  cuenta: Map<string, string[]>,
  archivo: string,
): string[] {
  const desde = new Set(
    [...codigo.matchAll(/\.from\('([a-z_]+)'\)/gi)].map(m => m[1]!.toLowerCase()),
  )

  const problemas: string[] = []
  for (const emb of embebidos(codigo)) {
    if (emb.desambiguado) continue
    for (const origen of desde) {
      const fks = cuenta.get(par(origen, emb.tabla)) ?? []
      if (fks.length > 1) {
        problemas.push(
          `${archivo}: embeber '${emb.tabla}' desde '${origen}' es ambiguo — hay ` +
          `${fks.length} llaves foráneas entre las dos tablas (${fks.join(', ')}). ` +
          `PostgREST rechaza la consulta entera con PGRST201.`,
        )
      }
    }
  }
  return problemas
}
