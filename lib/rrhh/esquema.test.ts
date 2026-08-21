import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'

/**
 * La premisa del cortafuegos de compensación, verificada contra las MIGRACIONES.
 *
 * Todo `lib/rrhh/compensacion.ts` protege el salario eligiendo qué columnas viajan. Pero eso
 * protege lo que RRHH lee: `lib/it-manager/queries.ts` hace `select('*')` sobre `employees` en
 * cinco lugares, y ahí no hay lista de columnas que filtrar. Lo único que impide que un técnico de
 * IT vea un salario es que el salario NO ESTÉ en `employees` — vive en `rrhh_contratos`, y la
 * cuenta bancaria en `rrhh_expediente`.
 *
 * Esa premisa no la sostiene ningún tipo ni ninguna consulta: la sostiene el esquema. Un
 * `alter table employees add column salario_base` en una migración futura la rompería en silencio
 * y sin tocar una línea de TypeScript — el cortafuegos seguiría compilando y ya no protegería
 * nada. Este test es lo que hace que ese cambio no pase inadvertido.
 *
 * Se lee de las migraciones y no de la base porque es lo que corre en CI sin credenciales. La
 * verificación contra un Postgres real está en el cierre del plan del Incremento 2.
 */

const DIR = 'supabase/migrations'

/** Las columnas ORGANIZACIONALES que RRHH agregó a employees. Nada de esto es sensible. */
const COLUMNAS_PERMITIDAS = [
  'empresa_id', 'departamento_id', 'puesto_id', 'jefe_id', 'tipo_contrato', 'estado_laboral',
] as const

/**
 * Lo que NUNCA puede aparecer en `employees`, por raíz de palabra. No es una lista de nombres
 * exactos: `salario_base`, `salario_mensual` y `salarioBase` caen los tres en 'salario'.
 */
const RAICES_PROHIBIDAS = [
  'salario', 'salary', 'sueldo', 'cuenta_banc', 'banco', 'identidad', 'rtn',
  'ihss', 'rap', 'fecha_nacimiento', 'genero', 'estado_civil', 'direccion',
] as const

function migraciones(): { archivo: string; sql: string }[] {
  return readdirSync(DIR)
    .filter(f => f.endsWith('.sql'))
    .sort()
    .map(f => ({ archivo: f, sql: readFileSync(`${DIR}/${f}`, 'utf8') }))
}

/** Las columnas que cada migración agrega a `employees`, con el archivo donde lo hace. */
function columnasAgregadasAEmployees(): { archivo: string; columna: string }[] {
  const encontradas: { archivo: string; columna: string }[] = []

  for (const { archivo, sql } of migraciones()) {
    // Cada `alter table employees` y lo que le sigue hasta el `;` que cierra la sentencia.
    const bloques = sql.matchAll(/alter\s+table\s+(?:only\s+)?employees\b([^;]*);/gi)
    for (const b of bloques) {
      for (const col of b[1]!.matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?([a-z_]+)/gi)) {
        encontradas.push({ archivo, columna: col[1]!.toLowerCase() })
      }
    }
  }
  return encontradas
}

describe('el esquema de employees', () => {
  const agregadas = columnasAgregadasAEmployees()

  /** Si esto encuentra cero, el test de abajo pasaría por vacío y no por correcto. */
  it('el lector encuentra de verdad las columnas que las migraciones agregan', () => {
    expect(agregadas.length).toBeGreaterThan(0)
    expect(agregadas.map(a => a.columna).sort()).toEqual([...COLUMNAS_PERMITIDAS].sort())
  })

  it('ninguna migración agrega una columna sensible a employees', () => {
    for (const { archivo, columna } of agregadas) {
      for (const raiz of RAICES_PROHIBIDAS) {
        expect(
          columna.includes(raiz),
          `${archivo} agrega employees.${columna}, que contiene "${raiz}". El salario vive en ` +
          `rrhh_contratos y la identidad en rrhh_expediente: IT Manager hace select('*') sobre ` +
          `employees y esa columna quedaría visible para cualquier técnico.`,
        ).toBe(false)
      }
    }
  })

  /**
   * El otro lado de la misma premisa: las tablas satélite existen y son donde vive lo sensible.
   * Si alguien las borrara y moviera las columnas a `employees`, el test de arriba lo cacharía
   * solo si lo hiciera con un `alter table`; esto exige además que las satélite sigan ahí.
   */
  it('las tablas satélite que aíslan lo sensible siguen creándose', () => {
    const todo = migraciones().map(m => m.sql).join('\n')
    for (const tabla of ['rrhh_expediente', 'rrhh_contratos']) {
      expect(todo).toContain(`create table if not exists ${tabla}`)
    }
  })

  /** `select('*')` sigue prohibido dentro de lib/rrhh: ahí sí hay listas de columnas que respetar. */
  it('ninguna consulta de lib/rrhh usa select(*)', () => {
    const archivos = readdirSync('lib/rrhh').filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    for (const f of archivos) {
      const fuente = readFileSync(`lib/rrhh/${f}`, 'utf8')
      expect(fuente.includes(".select('*')"), `lib/rrhh/${f} usa select('*')`).toBe(false)
    }
  })
})
