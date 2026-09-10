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

const DIRS = ['lib/rrhh', 'lib/it-manager']

async function archivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await archivosTs(ruta)))
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) salida.push(ruta)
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
    // Por eso va FUERA del it.fails: si la asercion estuviera adentro y la lista fuera vacía,
    // el test fallaría, pero como está marcado it.fails eso se reportaría como "falló como se
    // esperaba" — o sea VERDE. Problema perfectamente escondido.
    //
    // Acá, si DIRS está mal (directorio inexistente o vacío), el test falla de verdad.
    // Exigimos que CADA directorio aporte al menos un archivo: si uno estuviera sin cubrir,
    // ese directorio retornaría [] y el test lo detecta.
    for (const dir of DIRS) {
      const archivos = await archivosTs(dir)
      expect(archivos.length, `${dir} no aporta archivos al recorrido`).toBeGreaterThan(0)
    }
  })

  // Queda en rojo a propósito hasta la Task 10, que es la que migra las consultas de employees.
  // `it.fails` lo mantiene VISIBLE y ejecutándose: si alguien arregla las consultas antes de
  // tiempo, este test falla POR PASAR y avisa que hay que quitarle el `.fails`. Un `it.skip` no
  // daría ese aviso — se quedaría apagado y nadie se enteraría.
  it.fails('no hay .from() directo sobre las tablas ya migradas', async () => {
    const rutas = (await Promise.all(DIRS.map(archivosTs))).flat()
    const contenidos = await Promise.all(
      rutas.map(async r => [r, await readFile(r, 'utf8')] as const),
    )

    const infracciones: string[] = []
    for (const [ruta, texto] of contenidos) {
      const normalizada = ruta.replace(/\\/g, '/')
      if (ARCHIVOS_EXENTOS.includes(normalizada)) continue
      for (const tabla of TABLAS_CON_EMPRESA) {
        if (texto.includes(`.from('${tabla}')`)) {
          infracciones.push(`${normalizada} consulta '${tabla}' sin pasar por el ambito`)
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
