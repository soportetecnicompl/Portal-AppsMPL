import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'
import { COLUMNAS_EMPLEADO_IT } from '@/lib/it-manager/queries'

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

/**
 * Las columnas ORGANIZACIONALES y de CONTACTO LABORAL que RRHH agregó a employees. Nada de esto
 * es sensible, y esa es la única razón por la que puede vivir acá.
 *
 * `telefono_trabajo` y `extension` entraron con el directorio. Están en `employees` y no en
 * `rrhh_expediente` a propósito: el directorio los publica a toda la empresa, y una lectura así no
 * puede tocar la tabla donde viven la identidad, el RTN y la cuenta bancaria. El teléfono
 * PERSONAL sigue en el expediente y no sale de ahí — la distinción es el punto.
 *
 * Que esta lista exista es lo que hizo que agregar esas dos columnas fuera una decisión y no un
 * descuido: el test falló al correr las migraciones nuevas y obligó a escribirlas acá.
 *
 * `fecha_ingreso_grupo` la agrego el multiempresa (Incremento 1). Es una FECHA de antiguedad en el
 * grupo, no compensacion: no dice cuanto gana nadie. Vive en employees y no en rrhh_contratos
 * porque es de la persona y no del contrato — sobrevive a que le cambien el contrato.
 */
const COLUMNAS_PERMITIDAS = [
  'empresa_id', 'departamento_id', 'puesto_id', 'jefe_id', 'tipo_contrato', 'estado_laboral',
  'fecha_ingreso_grupo', 'telefono_trabajo', 'extension',
] as const

/**
 * Columnas de `employees` que existen pero IT Manager NO debe leer. Cada una está acá por decisión:
 * `lib/it-manager/queries.ts` enumera las columnas que sí lee (`COLUMNAS_EMPLEADO_IT`) y el test de
 * abajo exige que ninguna de éstas esté en esa lista.
 *
 * `correo_personal`: a donde se mandan las credenciales de quien ingresa. Es un dato de contacto
 * personal, no de planilla, pero tampoco es del técnico de IT.
 */
const COLUMNAS_SOLO_RRHH = ['correo_personal'] as const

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
    expect(agregadas.map(a => a.columna).sort())
      .toEqual([...COLUMNAS_PERMITIDAS, ...COLUMNAS_SOLO_RRHH].sort())
  })

  /**
   * Lo que sí protege a las columnas de COLUMNAS_SOLO_RRHH: que IT no las pida. Un `select('*')`
   * sobre employees las mandaría al navegador del técnico, así que se exige la lista explícita.
   */
  it('IT Manager lee employees con columnas explícitas y sin las de solo RRHH', () => {
    const columnas = COLUMNAS_EMPLEADO_IT.split(',')
    expect(columnas).not.toContain('*')
    for (const c of COLUMNAS_SOLO_RRHH) expect(columnas, `IT lee employees.${c}`).not.toContain(c)

    const fuente = readFileSync('lib/it-manager/queries.ts', 'utf8')
    expect(fuente).not.toMatch(/tabla\('employees',\s*'\*'/)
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
    const archivos = readdirSync('lib/rrhh')
      .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !esCopiaDeConflicto(f))
    for (const f of archivos) {
      const fuente = readFileSync(`lib/rrhh/${f}`, 'utf8')
      expect(fuente.includes(".select('*')"), `lib/rrhh/${f} usa select('*')`).toBe(false)
    }
  })
})

/**
 * ESTRUCTURAL: hay UN SOLO camino para incorporar a alguien al padrón.
 *
 * Decisión de MPL en el Incremento 3: *"IT debe alimentarse de los empleados de RRHH"*. Antes era
 * al revés — `employees` solo se podía crear desde IT Manager — y el problema de fondo era que el
 * alta la hacía el portal que **no tenía la fecha de ingreso**, de la que dependen la antigüedad,
 * el derecho a vacaciones del artículo 346 y la preparación del equipo.
 *
 * Una decisión así se erosiona sola: alguien necesita crear a alguien rápido, agrega un formulario
 * "temporal" en IT, y la fecha de ingreso vuelve a viajar por WhatsApp. Este test la sostiene, para
 * que no dependa de que alguien se acuerde de por qué se tomó.
 */
describe('el padrón se escribe en un solo lugar', () => {
  const RRHH = 'lib/rrhh/padron-actions.ts'

  it('el alta de RRHH existe y es la que inserta en employees', () => {
    const fuente = readFileSync(RRHH, 'utf8')
    expect(fuente).toContain('export async function crearColaborador')
    expect(fuente).toContain("from('employees')")
    expect(fuente).toContain('.insert(')
  })

  /**
   * No se dejó sin llamadores: una server action huérfana sigue siendo un endpoint HTTP que crea
   * empleados sin fecha de ingreso ni capa organizacional, o sea la puerta que el cambio cerró.
   */
  it('createEmployee de IT Manager ya no existe', () => {
    const fuente = readFileSync('lib/it-manager/actions.ts', 'utf8')
    expect(fuente).not.toContain('export async function createEmployee')
    // `updateEmployee` y `deleteEmployee` SÍ se quedan: cambió quién da de alta, no quién administra.
    expect(fuente).toContain('export async function updateEmployee')
    expect(fuente).toContain('export async function deleteEmployee')
  })

  it('ningún componente de IT Manager inserta en employees', () => {
    for (const f of readdirSync('components/it-manager').filter(f => f.endsWith('.tsx') && !esCopiaDeConflicto(f))) {
      const fuente = readFileSync(`components/it-manager/${f}`, 'utf8')
      expect(fuente.includes('createEmployee'), `components/it-manager/${f} crea empleados`).toBe(false)
      expect(fuente.includes("from('employees')"), `components/it-manager/${f} escribe employees`).toBe(false)
    }
  })

  /**
   * Y en todo el repo hay exactamente UN `insert` sobre `employees`. Es la comprobación que cierra
   * la puerta de verdad: las tres de arriba miran archivos concretos, esta mira todos.
   */
  /**
   * Las lecturas van en PARALELO, y no es una optimización gratuita.
   *
   * Son ~200 archivos para 1.3 MB: el costo no es el tamaño, es la latencia de cada apertura. En una
   * carpeta sincronizada por OneDrive esa latencia se dispara cuando el disco está ocupado, y en
   * serie se suman las 200 esperas — este test llegó a pasarse del límite de 5 s de vitest y a
   * fallar por timeout con el código intacto. Solapándolas tarda 96 ms en vez de 341 con el caché
   * caliente, y la diferencia crece justo cuando el disco va lento, que es cuando fallaba.
   *
   * El límite explícito de 20 s es el cinturón, por si aun así le toca un momento malo: es una
   * prueba de I/O, no de CPU, y su duración depende de la máquina más que del código.
   */
  it('en todo el repo hay un solo insert sobre employees', async () => {
    const archivos: string[] = []
    const recorrer = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.next' || e.name === '.git') continue
        // Ver el comentario de lib/copias-de-conflicto.ts: este recorrido es el que más las notaba,
        // porque mira el repo entero.
        if (esCopiaDeConflicto(e.name)) continue
        const ruta = `${dir}/${e.name}`
        if (e.isDirectory()) recorrer(ruta)
        else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.test.ts')) archivos.push(ruta)
      }
    }
    recorrer('lib')
    recorrer('components')
    recorrer('app')

    const fuentes = await Promise.all(archivos.map(f => readFile(f, 'utf8')))

    /*
      `.from('employees')` seguido de `.insert(` SIN que en el medio aparezca otro `.from(`.
      
      La versión anterior era `[\s\S]{0,200}?` a secas, y eso mide proximidad, no pertenencia:
      daba positivo cuando un `.from('employees').update(...)` quedaba a menos de 200 caracteres
      de un `.insert(` sobre OTRA tabla. Pasó de verdad —`asignarPuesto` actualiza el puesto y
      enseguida inserta el movimiento en `rrhh_movimientos`— y la prueba acusó un insert al padrón
      que no existe. `asignarJefe` hace exactamente lo mismo y no lo acusaba: sólo porque el
      comentario que tiene en medio empuja el `.insert(` más allá de los 200 caracteres. Un test
      que depende de cuánto se comenta el código no está midiendo el código.
      
      Con el `(?!\.from\()` intercalado, la cadena tiene que llegar al `.insert(` sin pasar por
      otra tabla. La ventana se amplía a 400 porque ya no hace falta que sea corta para acotar el
      falso positivo: lo acota la condición, no la distancia.
    */
    const insertan = archivos.filter(
      (_, i) => /from\('employees'\)(?:(?!\.from\()[\s\S]){0,400}?\.insert\(/.test(fuentes[i]),
    )

    expect(insertan).toEqual([RRHH])
  }, 20_000)
})
