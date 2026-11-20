import { describe, it, expect, vi, afterEach } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fechaEnHonduras } from './fechas'
import { esCopiaDeConflicto } from './copias-de-conflicto'

/**
 * El día de Honduras, y el guardián que impide que vuelva a salir de UTC.
 *
 * Vercel y Supabase corren en UTC. Honduras es UTC-6 sin horario de verano, así que entre las
 * 18:00 y la medianoche de Honduras el servidor YA ESTÁ en el día siguiente: todo lo que recorte
 * `new Date().toISOString()` a diez caracteres devuelve mañana.
 *
 * El instante que usan estas pruebas, 2026-10-12T01:00:00Z, es exactamente eso: la una de la
 * mañana del 12 en UTC es todavía las siete de la tarde del 11 en Honduras.
 */

// 01:00 UTC del 12 = 19:00 del 11 en Honduras. Dentro de la ventana peligrosa.
const EN_LA_VENTANA = new Date('2026-10-12T01:00:00Z')
// 18:00 UTC del 11 = 12:00 del 11 en Honduras. Fuera de la ventana: los dos días coinciden.
const FUERA_DE_LA_VENTANA = new Date('2026-10-11T18:00:00Z')

afterEach(() => {
  vi.useRealTimers()
})

describe('fechaEnHonduras', () => {
  it('dentro de la ventana devuelve el día de Honduras, no el de UTC', () => {
    expect(fechaEnHonduras(EN_LA_VENTANA)).toBe('2026-10-11')
  })

  it('fuera de la ventana los dos días coinciden', () => {
    expect(fechaEnHonduras(FUERA_DE_LA_VENTANA)).toBe('2026-10-11')
  })

  it('pasada la medianoche de Honduras ya es el día nuevo', () => {
    // 06:30 UTC son las 00:30 en Tegucigalpa: el día cambió de los dos lados.
    expect(fechaEnHonduras(new Date('2026-09-01T06:30:00Z'))).toBe('2026-09-01')
  })

  it('sin argumento lee el reloj del proceso', () => {
    vi.useFakeTimers()
    vi.setSystemTime(EN_LA_VENTANA)
    expect(fechaEnHonduras()).toBe('2026-10-11')
  })

  it('no depende de la zona del proceso: el 31 de diciembre tampoco cambia de año', () => {
    // 02:00 UTC del 1 de enero es todavía el 31 de diciembre en Honduras. Es el caso que le
    // cambiaba el año al número de un reclamo.
    expect(fechaEnHonduras(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12-31')
  })
})

/**
 * El guardián.
 *
 * Comprueba COMPORTAMIENTO —¿aparece el patrón prohibido en un archivo?— y no recorta bloques del
 * fuente. Los tests que parten el fuente por líneas en blanco ya fallaron en este repo sólo en
 * Windows, por los saltos de línea CRLF (ver lib/empresas/tablas.test.ts).
 *
 * Prohíbe UNA cosa concreta: recortar a día un `new Date()` sin argumento.
 *
 * Lo que NO prohíbe, a propósito:
 *
 *   - `new Date().toISOString()` entero, sin recortar. Eso es un `timestamptz`, un instante
 *     absoluto, y es correcto: la base lo guarda con su zona. Hay casi treinta así en el repo.
 *   - `new Date(ms).toISOString().slice(0, 10)` CON argumento, donde `ms` sale de una fecha ISO ya
 *     parseada. Ésa es la aritmética en UTC que el repo usa a propósito (lib/rrhh/habiles.ts,
 *     saldo.ts, parametros.ts, calendario.ts…): el resultado no debe depender de ninguna zona, y
 *     cambiarla rompería las cuentas de días hábiles y saldos.
 *
 * La diferencia entre las dos es el argumento. Sin argumento es "ahora", y "ahora" recortado a
 * día tiene que recortarse en Honduras.
 */

const DIRS = ['lib', 'app', 'components']

// `new Date()` + `.toISOString()` + cualquiera de las tres formas de recortar a día.
const PROHIBIDO =
  /new\s+Date\(\s*\)\s*\.toISOString\(\s*\)\s*(?:\.slice\(\s*0\s*,\s*10\s*\)|\.substring\(\s*0\s*,\s*10\s*\)|\.split\(\s*['"]T['"]\s*\)\s*\[\s*0\s*\])/

async function archivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    // Ver lib/copias-de-conflicto.ts: una copia de OneDrive de antes de que el día de
    // Honduras existiera todavía recorta `toISOString()`, y este guardián la denunciaría.
    if (esCopiaDeConflicto(e.name)) continue
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await archivosTs(ruta)))
    else if (
      (e.name.endsWith('.ts') || e.name.endsWith('.tsx')) &&
      !e.name.endsWith('.test.ts') &&
      !e.name.endsWith('.test.tsx')
    )
      salida.push(ruta)
  }
  return salida
}

describe('nadie calcula "hoy" en UTC', () => {
  it('el recorrido de DIRS encuentra archivos en cada directorio', async () => {
    // Sin esta aserción el guardián puede aprobar sin leer un solo archivo: si `archivosTs`
    // devolviera lista vacía, el bucle no iteraría, `infracciones` quedaría [] y la siguiente
    // aserción pasaría sin haber verificado nada. Va aparte, como en tablas.test.ts.
    for (const dir of DIRS) {
      const archivos = await archivosTs(dir)
      expect(archivos.length, `${dir} no aporta archivos al recorrido`).toBeGreaterThan(0)
    }
  })

  it('ningún archivo recorta a día un `new Date()` sin argumento', async () => {
    const infracciones: string[] = []

    for (const dir of DIRS) {
      for (const ruta of await archivosTs(dir)) {
        const fuente = await readFile(ruta, 'utf8')
        // Se recorre por línea sólo para poder NOMBRAR la línea en el mensaje de error. La
        // detección es sobre el texto crudo de cada línea, sin partir bloques: CRLF no la afecta.
        fuente.split('\n').forEach((linea, i) => {
          if (PROHIBIDO.test(linea)) infracciones.push(`${ruta}:${i + 1}`)
        })
      }
    }

    expect(
      infracciones,
      `Estos sitios calculan "hoy" en UTC. Entre las 18:00 y la medianoche de Honduras devuelven ` +
        `mañana. Usar \`fechaEnHonduras()\` de @/lib/fechas:\n  ${infracciones.join('\n  ')}`,
    ).toEqual([])
  })
})
