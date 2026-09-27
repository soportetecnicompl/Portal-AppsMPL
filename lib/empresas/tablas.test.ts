import { describe, it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ARCHIVOS_EXENTOS, TABLAS_CON_EMPRESA, TABLAS_DERIVADAS } from './tablas'

/**
 * El guardián del aislamiento.
 *
 * El filtro de empresa vive en TypeScript (no hay RLS: todo consulta con la service role key), así
 * que lo único que impide que una consulta se escape es que nadie escriba `.from('employees')`
 * suelto. Este test es eso: la regla, verificada.
 *
 * Comprueba COMPORTAMIENTO —¿aparece la cadena prohibida en un archivo que no está exento?— y no
 * recorta bloques del fuente. Los tests que parten el fuente por líneas en blanco ya fallaron en
 * este repo solo en Windows, por los saltos de línea CRLF.
 */

/**
 * `app` entró con el Incremento de Google Workspace.
 *
 * Hasta entonces el guardián solo miraba `lib/`, y eso dejaba fuera a los route handlers y a las
 * páginas de servidor, que consultan `employees` igual que cualquier módulo de `lib`. El agujero
 * de aislamiento cruzado que este mismo branch cerró salió justamente de un archivo que nadie
 * estaba mirando, así que la red se extiende a donde vive el código nuevo.
 */
const DIRS = ['lib/rrhh', 'lib/it-manager', 'app']

/**
 * Se aceptan `.ts` y `.tsx`: en `app/` una página de servidor es un `.tsx` y consulta la base
 * igual que un `.ts`. Se excluyen los dos sufijos de test — un test que menciona la tabla no es
 * una consulta de producción.
 */
function esFuente(nombre: string): boolean {
  if (nombre.endsWith('.test.ts') || nombre.endsWith('.test.tsx')) return false
  return nombre.endsWith('.ts') || nombre.endsWith('.tsx')
}

async function archivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await archivosTs(ruta)))
    else if (esFuente(e.name)) salida.push(ruta)
  }
  return salida
}

describe('la lista de tablas', () => {
  it('no repite una tabla en los dos grupos', () => {
    for (const t of TABLAS_CON_EMPRESA) {
      expect(Object.keys(TABLAS_DERIVADAS)).not.toContain(t)
    }
  })

  it('toda derivada apunta a un padre que si lleva empresa_id', () => {
    // Sin esto, una derivada podría "heredar" de otra derivada y la cadena nunca llegaría a una
    // columna real.
    for (const [hija, padre] of Object.entries(TABLAS_DERIVADAS)) {
      expect(TABLAS_CON_EMPRESA, `${hija} hereda de ${padre}`).toContain(padre)
    }
  })
})

describe('nadie consulta una tabla de tenant sin ambito', () => {
  it('el recorrido de DIRS encuentra archivos en cada directorio', async () => {
    // Sin esta asercion, el guardián puede aprobar sin leer un solo archivo: si archivosTs
    // retornara lista vacia, el bucle no iteraría e infracciones quedaría [], y la siguiente
    // asercion pasaría sin haber verificado nada.
    //
    // Esta asercion fue a propósito un test aparte (no dentro de un `it.fails` que hubo en la
    // Task 3): si hubiera estado adentro de un `it.fails` y la lista fuera vacía, el `it.fails`
    // se habría reportado como "falló como se esperaba" — o sea VERDE. Problema perfectamente
    // escondido. La Task 10 quitó el `it.fails` del guardián y ya no existe, pero la aserción
    // sigue separada por la misma razón: si DIRS está mal (directorio inexistente o vacío), el
    // test falla de verdad.
    //
    // Exigimos que CADA directorio aporte al menos un archivo: si uno estuviera sin cubrir,
    // ese directorio retornaría [] y el test lo detecta.
    for (const dir of DIRS) {
      const archivos = await archivosTs(dir)
      expect(archivos.length, `${dir} no aporta archivos al recorrido`).toBeGreaterThan(0)
    }
  })

  // ── Por qué la detección es de CO-OCURRENCIA y no de ausencia de `.from()` ──
  //
  // La primera versión de este test (Task 3) marcaba como infracción cualquier archivo con
  // `.from('employees')` fuera de ARCHIVOS_EXENTOS. Esa regla asumía una arquitectura —un cliente
  // envolvente que reemplaza `.from()` por completo (`clienteConAmbito`, §9.1 del diseño)— que la
  // Task 9 NO usó: en `lib/rrhh/queries.ts` y en el resto de los archivos migrados, el patrón es
  // `getSupabase().from('employees')...` seguido de `q = aplicarAmbito(q, ambito)` sobre la MISMA
  // consulta. El `.from('employees')` sigue ahí, a propósito, así que la regla original marcaba
  // como infracción hasta a los archivos ya migrados — no podía pasar nunca con esta arquitectura.
  //
  // La regla que sí es cierta para este patrón es de CO-OCURRENCIA: un archivo que consulta una
  // tabla de `TABLAS_CON_EMPRESA` tiene que además referenciar `aplicarAmbito` en alguna parte,
  // salvo que esté en `ARCHIVOS_EXENTOS`.
  //
  // ── La limitación, dicha en voz alta y no disimulada ──
  //
  // La co-ocurrencia NO verifica que TODAS las consultas del archivo estén filtradas: solo que el
  // archivo CONOCE el ámbito. Un archivo con diez `.from('employees')` y un solo `aplicarAmbito`
  // en una función que ninguna de las diez usa pasaría este test igual. Y eso no es hipotético:
  // la ronda 1 de la Task 9 dejó `getSaldosDelPadron` leyendo el padrón del grupo entero en
  // `lib/rrhh/saldo-server.ts`, que pasaba de rebote porque OTRA función del mismo archivo usa
  // `aplicarAmbito` — o sea, el hueco se aprovechó para no escribir la excepción.
  //
  // Y la detección es TEXTUAL, con `String.includes`: no mira el código, mira el archivo. Dos
  // consecuencias que conviene tener escritas porque son de la misma clase que la de arriba:
  //   - una mención de `aplicarAmbito` en un COMENTARIO o dentro de un string alcanza para eximir
  //     al archivo entero, sin que se aplique ningún filtro en ninguna consulta;
  //   - al revés, un `.from(tabla)` armado con una variable, con comillas dobles o partido en dos
  //     líneas no se detecta como consulta, así que ese archivo no se marca aunque no filtre nada.
  //
  // Verificar CADA consulta exige que el filtro sea inescapable en la propia consulta —el
  // `clienteConAmbito` del §9.1 del diseño, donde `db.tabla('employees')` YA viene filtrado y no
  // hay `.from()` suelto que auditar—, que es la tarea con la que abre el Incremento 2 (ver la
  // corrección del §10, que lo movió del Incremento 1 al 2 durante la ejecución). Hasta entonces,
  // esta co-ocurrencia es la red automática; la revisión de que cada consulta tenga su
  // `aplicarAmbito` (hecha a mano en la Task 9 y en esta migración) sigue siendo la que realmente
  // lo garantiza.
  it('todo archivo que consulta una tabla migrada conoce su ambito', async () => {
    const rutas = (await Promise.all(DIRS.map(archivosTs))).flat()
    const contenidos = await Promise.all(
      rutas.map(async r => [r, await readFile(r, 'utf8')] as const),
    )

    const infracciones: string[] = []
    for (const [ruta, texto] of contenidos) {
      const normalizada = ruta.replace(/\\/g, '/')
      if (ARCHIVOS_EXENTOS.includes(normalizada)) continue
      for (const tabla of TABLAS_CON_EMPRESA) {
        if (texto.includes(`.from('${tabla}')`) && !texto.includes('aplicarAmbito')) {
          infracciones.push(
            `${normalizada} consulta '${tabla}' pero no referencia aplicarAmbito en ningun lado`,
          )
        }
      }
    }

    expect(infracciones).toEqual([])
  })

  it('los archivos exentos existen de verdad', async () => {
    // Un exento con la ruta mal escrita es una excepcion que no exime nada y que nadie nota.
    const rutas = (await Promise.all(DIRS.map(archivosTs))).flat()
    const existentes = rutas.map(r => r.replace(/\\/g, '/'))
    for (const exento of ARCHIVOS_EXENTOS) {
      expect(existentes, `${exento} esta en ARCHIVOS_EXENTOS pero no existe`).toContain(exento)
    }
  })
})
