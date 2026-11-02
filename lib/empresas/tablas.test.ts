import { describe, it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ARCHIVOS_EXENTOS, TABLAS_CON_EMPRESA } from './tablas'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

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

const DIRS = ['lib/rrhh', 'lib/it-manager', 'app', 'lib/empresas', 'lib/google']

async function archivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await archivosTs(ruta)))
    // Las copias de conflicto de OneDrive no son código del proyecto: son fotos viejas del repo que
    // este guardián leía como archivos nuevos y denunciaba en bloque. Ver lib/copias-de-conflicto.ts.
    else if (
      (e.name.endsWith('.ts') || e.name.endsWith('.tsx')) &&
      !e.name.endsWith('.test.ts') &&
      !e.name.endsWith('.test.tsx') &&
      !esCopiaDeConflicto(e.name)
    )
      salida.push(ruta)
  }
  return salida
}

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

  // ── Por qué la regla es "cero `.from()` directo" y no co-ocurrencia ──
  //
  // Esta ES la regla original (Task 3): un archivo no exento no puede contener
  // `.from('<tabla de tenant>')`. Se bajó a co-ocurrencia en la Task 9 y volvió acá en esta tarea
  // — vale la pena escribir por qué en los dos sentidos, para que a nadie se le ocurra bajarla nunca
  // más sin volver a leer esto.
  //
  // ── Por qué no se sostenía en el Incremento 1 ──
  //
  // Hasta la Task 9 de este incremento no existía un cliente envolvente: cada consulta hacía
  // `getSupabase().from('employees')...` y le aplicaba `aplicarAmbito(q, ambito)` A LA MISMA
  // consulta, a mano. El `.from('employees')` literal quedaba en el archivo A PROPÓSITO — es la
  // forma en la que el filtro se aplicaba. Con esa arquitectura, "cero `.from()`" no era una regla
  // estricta: era una regla que ningún archivo migrado correctamente podía cumplir jamás. Bajarla a
  // co-ocurrencia (¿el archivo menciona `aplicarAmbito` en algún lado?) fue lo único verificable sin
  // parsear el código — y quedó débil a propósito: un archivo con diez consultas y un solo
  // `aplicarAmbito` en una función que ninguna de las diez usa pasaba igual. No era hipotético: la
  // ronda 1 de la Task 9 dejó `getSaldosDelPadron` leyendo el padrón del grupo entero de rebote,
  // porque OTRA función del mismo archivo usaba `aplicarAmbito`.
  //
  // ── Por qué sí se sostiene ahora ──
  //
  // La Task 9 (Incremento 2, Tasks 1-6 de este plan) construyó `clienteConAmbito` (`lib/empresas/
  // cliente.ts`): `db.tabla('employees')` filtra DENTRO del envoltorio, y el `.from()` desaparece
  // del módulo que llama. Con eso, un archivo migrado de verdad YA NO tiene `.from('employees')`
  // literal — la regla estricta puede pasar, y donde no pasa (updates en bloque, deletes por clave
  // compuesta, cron sin ámbito, lecturas ANTES de que exista un ámbito) es porque `aplicarAmbito` se
  // sigue aplicando a mano por una limitación real de la API del cliente, no porque el archivo no
  // filtre — y esos casos van con su motivo escrito en `ARCHIVOS_EXENTOS`, uno por uno.
  //
  // ── Lo que esta regla SIGUE sin poder ver ──
  //
  // La detección es TEXTUAL, con `String.includes`: no mira el código, mira el archivo. Un
  // `.from(tabla)` armado con una variable, con comillas dobles o partido en dos líneas no se
  // detecta como consulta. Verificar por consulta cierra el hueco de la co-ocurrencia (un archivo ya
  // no puede "tomar prestado" el `aplicarAmbito` de otra función), pero sigue dependiendo de que
  // quien escriba una consulta nueva use `.from('tabla_literal')` — que es como se escribe siempre
  // en este repo, y es lo que hace de este chequeo textual algo razonable y no una promesa vacía.
  it('ningun archivo no exento hace .from() directo sobre una tabla de tenant', async () => {
    const rutas = (await Promise.all(DIRS.map(archivosTs))).flat()
    const contenidos = await Promise.all(
      rutas.map(async r => [r, await readFile(r, 'utf8')] as const),
    )

    const exentas = new Set(ARCHIVOS_EXENTOS.map(e => e.ruta))
    const infracciones: string[] = []
    for (const [ruta, texto] of contenidos) {
      const normalizada = ruta.replace(/\\/g, '/')
      if (exentas.has(normalizada)) continue
      for (const tabla of TABLAS_CON_EMPRESA) {
        if (texto.includes(`.from('${tabla}')`)) {
          infracciones.push(`${normalizada} hace .from('${tabla}') directo, sin exencion`)
        }
      }
    }

    expect(infracciones).toEqual([])
  })

  it('las seis tablas del dominio de ausencias llevan ámbito', () => {
    for (const t of [
      'rrhh_ausencias',
      'rrhh_solicitudes',
      'rrhh_incapacidades',
      'rrhh_periodos_vacaciones',
      'rrhh_comentarios',
      'rrhh_avisos_enviados',
    ]) {
      expect(TABLAS_CON_EMPRESA, t).toContain(t)
    }
  })

  it('los archivos exentos existen de verdad', async () => {
    // Un exento con la ruta mal escrita es una excepcion que no exime nada y que nadie nota.
    const rutas = (await Promise.all(DIRS.map(archivosTs))).flat()
    const existentes = rutas.map(r => r.replace(/\\/g, '/'))
    for (const exento of ARCHIVOS_EXENTOS) {
      expect(existentes, `${exento.ruta} esta en ARCHIVOS_EXENTOS pero no existe`).toContain(exento.ruta)
    }
  })

  // ── Por qué una exencion tiene que decir CUANTAS consultas tapa ──
  //
  // La exencion es del ARCHIVO entero, no de la consulta, y eso no se puede cambiar sin que el
  // guardian pase de comparar texto a parsear codigo (la fragilidad que evita a proposito). Hasta
  // esta tarea, la mitigacion de ese limite era una promesa escrita: «cada entrada dice
  // EXACTAMENTE que consulta cubre, asi que una consulta nueva sin mencion la atrapa una revision
  // de codigo». La promesa ya fallo una vez en esta misma rama: la entrada de `padron-actions.ts`
  // decia "dos consultas" y habia tres. Lo atrapo un revisor, no el test.
  //
  // Con el conteo declarado, una consulta nueva en un archivo exento rompe el test en vez de
  // pasar invisible. Y se compara con `toBe`, no con `toBeGreaterThan`: una de MENOS tambien
  // falla, para que una exencion que quedo sin uso se borre en vez de seguir cubriendo el archivo
  // para siempre.
  it('cada exento tapa exactamente las consultas que declara', async () => {
    const medidos: Record<string, number> = {}
    const declarados: Record<string, number> = {}

    for (const exento of ARCHIVOS_EXENTOS) {
      const texto = await readFile(exento.ruta, 'utf8')
      let hits = 0
      for (const tabla of TABLAS_CON_EMPRESA) {
        hits += texto.split(`.from('${tabla}')`).length - 1
      }
      medidos[exento.ruta] = hits
      declarados[exento.ruta] = exento.apariciones
    }

    // Se comparan los dos objetos enteros y no una asercion por archivo: asi el mensaje de error
    // muestra de una sola vez cual se movio y en cuanto, en vez de parar en el primero.
    expect(medidos).toEqual(declarados)
  })
})
