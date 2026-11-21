import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * La regla de marcado del Frente B, hecha cumplir.
 *
 * ── Qué problema resuelve ──
 *
 * En este repositorio hay 32 planes anteriores a este frente con 1 759 casillas sin marcar, y en
 * veintinueve de ellos no hay UNA sola marca. No es que el marcado se haya atrasado: nunca
 * ocurrió. Así, un plan deja de decir qué se hizo y pasa a decir qué se pensaba hacer, que es una
 * pregunta distinta y mucho menos útil cuando hay que decidir un despliegue.
 *
 * La regla —«al mergear una tarea se marcan sus casillas en el mismo commit»— ya se había escrito
 * antes, como recomendación en la cola de un plan. Así falló. Lo que cambia acá no es la regla,
 * es que hay algo que la comprueba.
 *
 * ── Las DOS direcciones, y por qué hacen falta las dos ──
 *
 * Para cada `### Task` de `docs/superpowers/plans/2026-11-20-frente-b-fugas.md`:
 *
 *   testigo VERDADERO → todas sus casillas en `[x]` y un `**Commit:**` escrito;
 *   testigo FALSO     → todas sus casillas en `[ ]` y ningún commit.
 *
 * La primera dirección atrapa «mergeé y no toqué el plan», que es el defecto histórico. La
 * segunda atrapa «marqué la casilla y el trabajo no está», que es el defecto que aparece en
 * cuanto alguien se toma en serio la primera. Con una sola de las dos, la otra mentira pasa.
 *
 * ── Por qué el testigo mira el CÓDIGO y no este documento ──
 *
 * Un guardián que comparase el documento consigo mismo no comprobaría nada: diría que el plan es
 * coherente con el plan. El testigo es una condición sobre el repositorio —un archivo que existe,
 * una cadena que solo aparece después del arreglo— con la misma disciplina que
 * `supabase/migrations/verificar-estado-base.sql`: no alcanza con nombrar algo que la tarea toca,
 * tiene que ser algo que ANTES no estaba.
 *
 * ── Por qué NO se consulta `git log` ──
 *
 * Sería la comprobación obvia —«¿existe este commit?»— y está descartada a propósito. Un clon
 * superficial (`fetch-depth: 1`, el default de muchas configuraciones de CI) no tiene los commits
 * viejos, así que la comprobación respondería «no existe» para trabajo que sí está, y el guardián
 * se volvería rojo por una razón que no tiene nada que ver con el repositorio. Este test es
 * hermético: lee archivos y nada más. El commit se comprueba de FORMA, no de existencia; quien
 * quiera inventarse un sha de siete dígitos puede hacerlo, pero no puede inventarse el testigo.
 */

const RAIZ = process.cwd()
const PLAN = join(RAIZ, 'docs', 'superpowers', 'plans', '2026-11-20-frente-b-fugas.md')

/**
 * El único valor que se admite en lugar de un sha, y por qué existe.
 *
 * La tarea que escribe este guardián no puede nombrar el sha del commit que la cierra: ese commit
 * todavía no existe cuando se escribe el archivo. `pendiente` cubre exactamente esa vuelta, y el
 * test de más abajo exige que haya COMO MÁXIMO una — si hubiera dos, dejó de ser el caso del
 * huevo y la gallina y pasó a ser una excusa.
 */
const SIN_SHA = 'pendiente'

interface Tarea {
  nombre: string
  commit: string | null
  testigo: string | null
  casillas: { marcadas: number; sinMarcar: number }
}

function tareas(texto: string): Tarea[] {
  // Se parte por `### Task` a propósito: así los dos ejemplos de testigo que la cabecera del plan
  // muestra —dentro de un bloque de código, antes de la primera tarea— quedan fuera y no se leen
  // como si fueran de alguna tarea.
  const partes = texto.split(/^### Task /m).slice(1)
  return partes.map(p => {
    const cuerpo = p.split(/^## /m)[0]!
    return {
      nombre: cuerpo.split('\n')[0]!.trim(),
      commit: (cuerpo.match(/^\*\*Estado:\*\*.*\*\*Commit:\*\*\s*`([^`]+)`/m) ?? [])[1] ?? null,
      testigo: (cuerpo.match(/^\*\*Testigo:\*\*\s*(.+)$/m) ?? [])[1]?.trim() ?? null,
      casillas: {
        marcadas: (cuerpo.match(/^\s*- \[x\]/gm) ?? []).length,
        sinMarcar: (cuerpo.match(/^\s*- \[ \]/gm) ?? []).length,
      },
    }
  })
}

/**
 * Evalúa un testigo. Dos formas, a propósito: cuantas más formas admita, más fácil es escribir una
 * que parezca comprobar algo y no comprobe nada.
 *
 *   `ruta` contiene `texto`
 *   `ruta` existe
 *
 * Un testigo que no se pueda leer en una de las dos formas LANZA. No devuelve `false`: un testigo
 * mal escrito se leería como «la tarea no está hecha» y el mensaje mandaría a buscar el problema
 * al lado equivocado.
 */
function cumple(testigo: string): boolean {
  const contiene = testigo.match(/^`([^`]+)`\s+contiene\s+`([^`]+)`$/)
  if (contiene) {
    const ruta = join(RAIZ, contiene[1]!)
    return existsSync(ruta) && readFileSync(ruta, 'utf8').includes(contiene[2]!)
  }
  const existe = testigo.match(/^`([^`]+)`\s+existe$/)
  if (existe) return existsSync(join(RAIZ, existe[1]!))
  throw new Error(
    `testigo que no se entiende: «${testigo}». Las dos formas son ` +
      '`ruta` contiene `texto`, y `ruta` existe.',
  )
}

const TEXTO = readFileSync(PLAN, 'utf8')
const TAREAS = tareas(TEXTO)

describe('el plan del Frente B dice la verdad sobre sí mismo', () => {
  it('el plan existe y tiene tareas de verdad', () => {
    // Sin esto, todo lo de abajo pasaría por vacío si el archivo se renombrara o si cambiara el
    // encabezado de las tareas. Es el molde de no-vacuidad del repositorio.
    expect(TAREAS.length, 'no se encontraron tareas en el plan').toBeGreaterThanOrEqual(10)
    expect(TAREAS.filter(t => cumple(t.testigo!)).length, 'ningún testigo da verdadero')
      .toBeGreaterThanOrEqual(10)
  })

  it('cada tarea declara su testigo', () => {
    const sinTestigo = TAREAS.filter(t => !t.testigo).map(t => t.nombre)
    expect(
      sinTestigo,
      'una tarea sin testigo es una cuyo estado no se puede comprobar desde afuera, que es ' +
        'exactamente lo que este archivo vino a corregir.',
    ).toEqual([])
  })

  it('cada tarea tiene al menos una casilla', () => {
    const vacias = TAREAS.filter(t => t.casillas.marcadas + t.casillas.sinMarcar === 0)
    expect(vacias.map(t => t.nombre), 'una tarea sin pasos no se puede marcar ni dejar sin marcar').toEqual([])
  })

  it('lo que está hecho está marcado (la dirección que falló 1 759 veces)', () => {
    const malas = TAREAS
      .filter(t => cumple(t.testigo!))
      .filter(t => t.casillas.sinMarcar > 0 || !t.commit)
      .map(t => `${t.nombre} — testigo cumplido, ${t.casillas.sinMarcar} casilla(s) sin marcar` +
        `${t.commit ? '' : ', y sin commit'}`)
    expect(
      malas,
      'el trabajo de estas tareas está en el repositorio y el plan todavía dice que no. Marcá sus ' +
        'casillas y escribí su commit EN EL MISMO COMMIT que el trabajo, que es la regla que este ' +
        'archivo fija en su primera sección.',
    ).toEqual([])
  })

  it('lo que está marcado está hecho (la dirección que aparece al tomarse en serio la otra)', () => {
    const malas = TAREAS
      .filter(t => !cumple(t.testigo!))
      .filter(t => t.casillas.marcadas > 0 || (t.commit && t.commit !== SIN_SHA))
      .map(t => `${t.nombre} — testigo NO cumplido: «${t.testigo}»`)
    expect(
      malas,
      'estas tareas se dan por hechas y su testigo dice que no. O el trabajo no está, o el testigo ' +
        'apunta mal. Lo que NO se hace es bajar el testigo para que pase.',
    ).toEqual([])
  })

  it('cada commit declarado tiene forma de sha', () => {
    // De FORMA y no de existencia: ver la cabecera. Un clon superficial no tiene los commits
    // viejos, y un guardián que se pone rojo por el `fetch-depth` del CI se termina desactivando.
    const raros = TAREAS
      .filter(t => t.commit && t.commit !== SIN_SHA && !/^[0-9a-f]{7,40}$/.test(t.commit))
      .map(t => `${t.nombre}: «${t.commit}»`)
    expect(raros, 'un commit se escribe como sha de 7 a 40 hexadecimales').toEqual([])
  })

  it('como máximo UNA tarea puede decir «pendiente»', () => {
    // La vuelta del huevo y la gallina: la tarea que escribe este guardián no puede nombrar el sha
    // del commit que la cierra, porque todavía no existe. Con dos ya no es ese caso, es una excusa.
    const pendientes = TAREAS.filter(t => t.commit === SIN_SHA).map(t => t.nombre)
    expect(
      pendientes.length,
      `estas tareas dicen «${SIN_SHA}»: ${pendientes.join(', ')}. El commit siguiente que toque ` +
        'este archivo tiene que reemplazarlo por el sha real.',
    ).toBeLessThanOrEqual(1)
  })

  it('la regla está escrita, y antes del plan', () => {
    // Si alguien la mueve a la cola, vuelve a ser la recomendación que ya falló nueve veces.
    const regla = TEXTO.indexOf('## La regla de marcado')
    const primeraTarea = TEXTO.indexOf('### Task ')
    expect(regla, 'se borró la sección de la regla de marcado').toBeGreaterThan(-1)
    expect(regla, 'la regla quedó después de las tareas').toBeLessThan(primeraTarea)
  })
})

/**
 * El guardián, ejercitado contra documentos de mentira.
 *
 * Las doce tareas reales están TODAS hechas, así que con ellas la dirección «testigo falso» no se
 * puede ejercitar: pasaría por vacío y nadie se enteraría. Estos casos la ejercitan con planes
 * sintéticos, y de paso prueban el parser.
 */
describe('el guardián distingue los cuatro casos', () => {
  const plan = (commit: string, casilla: string, testigo: string) =>
    ['### Task X: de mentira', '',
      `**Estado:** cerrada · **Commit:** \`${commit}\``,
      `**Testigo:** ${testigo}`, '',
      `- [${casilla}] un paso`, ''].join('\n')

  const SI = '`package.json` existe'
  const NO = '`no/existe/en/ningun/lado.ts` existe'

  it('hecho y marcado: pasa', () => {
    const [t] = tareas(plan('abc1234', 'x', SI))
    expect(cumple(t!.testigo!)).toBe(true)
    expect(t!.casillas).toEqual({ marcadas: 1, sinMarcar: 0 })
    expect(t!.commit).toBe('abc1234')
  })

  it('hecho y SIN marcar: es el caso que falló 1 759 veces', () => {
    const [t] = tareas(plan('abc1234', ' ', SI))
    expect(cumple(t!.testigo!)).toBe(true)
    expect(t!.casillas.sinMarcar).toBe(1)
  })

  it('marcado y NO hecho: la mentira al revés', () => {
    const [t] = tareas(plan('abc1234', 'x', NO))
    expect(cumple(t!.testigo!)).toBe(false)
    expect(t!.casillas.marcadas).toBe(1)
  })

  it('ni hecho ni marcado: pasa, es una tarea que no empezó', () => {
    const [t] = tareas(plan(SIN_SHA, ' ', NO))
    expect(cumple(t!.testigo!)).toBe(false)
    expect(t!.casillas.marcadas).toBe(0)
  })

  it('un testigo de «contiene» mira el contenido, no solo el nombre', () => {
    expect(cumple('`package.json` contiene `"name"`')).toBe(true)
    expect(cumple('`package.json` contiene `esta cadena no está en el package.json`')).toBe(false)
  })

  it('un testigo que no se entiende LANZA, no devuelve false', () => {
    // Devolver `false` lo haría indistinguible de «la tarea no está hecha», y el mensaje mandaría
    // a buscar el problema al lado equivocado.
    expect(() => cumple('el archivo ese más o menos existe')).toThrow(/no se entiende/)
  })

  it('los ejemplos de la cabecera del plan NO se leen como tareas', () => {
    // La cabecera muestra dos líneas `**Testigo:**` dentro de un bloque de código. Si el parser
    // las tomara, habría tareas fantasma sin casillas y el guardián se volvería ruido.
    expect(TEXTO.match(/^\*\*Testigo:\*\*/gm)!.length, 'el plan tiene más líneas de testigo que tareas')
      .toBeGreaterThan(TAREAS.length)
    expect(TAREAS.every(t => t.nombre.length > 0)).toBe(true)
  })
})
