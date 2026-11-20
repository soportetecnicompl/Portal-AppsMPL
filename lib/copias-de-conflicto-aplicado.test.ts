import { describe, it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { esCopiaDeConflicto } from './copias-de-conflicto'

/**
 * El guardián del guardián: toda prueba que recorra carpetas del repositorio filtra las copias
 * de conflicto de OneDrive.
 *
 * `lib/copias-de-conflicto.ts` explica por qué existen. Lo que este archivo agrega es que el
 * filtro esté APLICADO, y la razón es concreta: el corredor de integración continua corre en
 * Linux limpio y no va a ver una copia de conflicto jamás. O sea que el filtro es código que la
 * máquina nunca ejercita, y su rotura solo se nota en la máquina donde el repo está sincronizado
 * —una sola— que es exactamente el patrón que produjo el defecto. Sin esta prueba, alguien borra
 * el filtro en un refactor y las 5727 siguen verdes.
 *
 * ── Dos cosas que aprendimos escribiéndolo ──
 *
 * 1. NO ALCANZA CON BUSCAR `readdirSync`. Cuando se arregló esto por primera vez, el alcance lo
 *    definía esa palabra, y quedaron fuera tres guardianes que recorren el fuente con el `readdir`
 *    asíncrono de `node:fs/promises`: `lib/rrhh/ambito-ausencias.test.ts`, `lib/rrhh/casos/
 *    aislamiento.test.ts` y `lib/fechas.test.ts`. Los tres denuncian infracciones, así que una
 *    copia vieja —con las consultas sin ámbito, con un `logActivity` sobre un caso, con un
 *    `toISOString()` recortado— se denunciaba como código vivo.
 *
 * 2. NO ALCANZA CON QUE EL NOMBRE APAREZCA. La verificación que traía el plan era
 *    `grep -q esCopiaDeConflicto "$f"`, y se satisface con una MENCIÓN en un comentario. Como el
 *    arreglo agrega comentarios que la nombran en todos los archivos, la comprobación habría dado
 *    la tarea por hecha sin que el filtro existiera. Es la tercera vez en este repositorio que un
 *    test estructural se deja engañar por un comentario (antes: `esquema.test.ts` y
 *    `embebidos.test.ts`). Por eso acá se exige una LLAMADA, sobre el código sin comentarios y sin
 *    la línea del import.
 */

const DIRS = ['lib', 'components', 'app', 'scripts']
const NO_ENTRAR = ['node_modules', '.next', '.git', '.superpowers', 'dist', 'coverage']

/**
 * Pruebas que recorren carpetas y NO necesitan el filtro, con el motivo.
 *
 * Una entrada acá es una promesa: que ese recorrido no lee archivos del proyecto. Si alguien la
 * agrega para callar al guardián, el motivo escrito es lo que lo delata en la revisión.
 */
const EXENTOS: Record<string, string> = {
  // Esta prueba recorre el repositorio para verificar a las demás; el filtro lo aplica ella misma
  // más abajo, pero su detector nombra las dos formas y se encontraría a sí misma.
  'lib/copias-de-conflicto-aplicado.test.ts':
    'es este archivo: aplica el filtro en su propio recorrido, unas líneas más abajo',
}

/** Quita comentarios de bloque y de línea. Un comentario no es código que se ejecute. */
function sinComentarios(codigo: string): string {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')
}

/**
 * ¿Este archivo recorre carpetas del repositorio?
 *
 * Las dos formas que usa el repo: `readdirSync` de `node:fs` y `readdir` de `node:fs/promises`.
 * Se pide el paréntesis para que cuente la LLAMADA y no la línea del import.
 */
export function recorreCarpetas(codigo: string): boolean {
  const limpio = sinComentarios(codigo)
  return /\breaddirSync\s*\(/.test(limpio) || /\breaddir\s*\(/.test(limpio)
}

/**
 * ¿Usa el filtro de verdad?
 *
 * Se exige una llamada `esCopiaDeConflicto(...)` sobre el código sin comentarios, y se descarta
 * antes la línea del import: importar la función y no llamarla deja el recorrido igual de ciego.
 */
export function usaElFiltro(codigo: string): boolean {
  const limpio = sinComentarios(codigo).replace(/^.*copias-de-conflicto'.*$/gm, '')
  return /\besCopiaDeConflicto\s*\(/.test(limpio)
}

async function pruebas(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    if (NO_ENTRAR.includes(e.name)) continue
    // El filtro que este archivo exige a los demás, aplicado acá.
    if (esCopiaDeConflicto(e.name)) continue
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await pruebas(ruta)))
    else if (/\.test\.tsx?$/.test(e.name)) salida.push(relative('.', ruta).split(sep).join('/'))
  }
  return salida
}

describe('el detector, con casos sintéticos', () => {
  it('reconoce las dos formas de recorrer carpetas', () => {
    expect(recorreCarpetas('const a = readdirSync(dir)')).toBe(true)
    expect(recorreCarpetas('const a = await readdir(dir, { withFileTypes: true })')).toBe(true)
  })

  it('no cuenta la línea del import como un recorrido', () => {
    expect(recorreCarpetas("import { readdirSync } from 'node:fs'")).toBe(false)
    expect(recorreCarpetas("import { readdir } from 'node:fs/promises'")).toBe(false)
  })

  it('no se deja engañar por un comentario que nombra el recorrido', () => {
    expect(recorreCarpetas('// esto NO hace readdirSync(dir)')).toBe(false)
    expect(recorreCarpetas('/* readdirSync(dir) iría acá */')).toBe(false)
  })

  it('reconoce el filtro cuando se llama', () => {
    expect(usaElFiltro('if (esCopiaDeConflicto(e.name)) continue')).toBe(true)
  })

  it('NO lo reconoce si solo está importado', () => {
    expect(usaElFiltro("import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'")).toBe(false)
  })

  it('NO lo reconoce si solo lo nombra un comentario — el engaño que ya pasó tres veces', () => {
    expect(usaElFiltro('// ver esCopiaDeConflicto(nombre) en lib/copias-de-conflicto.ts')).toBe(false)
    expect(usaElFiltro('/* acá habría que llamar a esCopiaDeConflicto(n) */')).toBe(false)
  })
})

describe('toda prueba que recorre carpetas filtra las copias de conflicto', () => {
  it('encuentra pruebas de verdad en cada directorio', async () => {
    // Sin esta aserción el guardián puede aprobar sin leer nada: si `pruebas()` devolviera lista
    // vacía, el bucle no iteraría y la aserción de abajo pasaría por vacía.
    for (const dir of DIRS) expect(await pruebas(dir), dir).not.toHaveLength(0)
  })

  it('ninguna recorre sin filtrar', async () => {
    const todas = (await Promise.all(DIRS.map(pruebas))).flat()
    const recorren: string[] = []
    const sinFiltro: string[] = []
    for (const ruta of todas) {
      const codigo = await readFile(ruta, 'utf8')
      if (!recorreCarpetas(codigo)) continue
      recorren.push(ruta)
      if (ruta in EXENTOS) continue
      if (!usaElFiltro(codigo)) sinFiltro.push(ruta)
    }

    // El conteo no se fija a un número exacto a propósito: agregar una prueba que recorra carpetas
    // es normal y no tiene que romper esto. Lo que no puede pasar es que el detector deje de
    // encontrar nada y el guardián apruebe por vacío. Cuando se escribió había 15.
    expect(recorren.length, 'el detector no encontró ningún recorrido').toBeGreaterThanOrEqual(10)

    expect(
      sinFiltro,
      `estas pruebas recorren carpetas del repositorio sin filtrar las copias de conflicto de ` +
        `OneDrive:\n${sinFiltro.join('\n')}\n\n` +
        `Agregar \`if (esCopiaDeConflicto(nombre)) continue\` (o \`return []\`) al principio del ` +
        `recorrido, ANTES de la rama de directorios: una carpeta copiada también se recorre entera. ` +
        `Ver lib/copias-de-conflicto.ts.`,
    ).toEqual([])
  })

  it('toda exención nombra una prueba que existe y recorre carpetas', async () => {
    const todas = (await Promise.all(DIRS.map(pruebas))).flat()
    for (const [ruta, motivo] of Object.entries(EXENTOS)) {
      expect(todas, `la exención de ${ruta} apunta a una prueba que no existe`).toContain(ruta)
      expect(motivo.length, `la exención de ${ruta} no explica por qué`).toBeGreaterThan(20)
    }
  })
})
