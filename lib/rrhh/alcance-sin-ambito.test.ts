import { describe, it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'
import { LECTURAS_SOLO_POR_ALCANCE, DEUDA_DEL_PR_2, LINEA_BASE } from './alcance-sin-ambito'

/**
 * El censo de `alcanzaA` no se atrasa.
 *
 * `alcanzaA(alcance, employeeId)` con alcance `'todos'` devuelve true para CUALQUIER id del grupo:
 * recorta de qué PERSONAS, no de qué EMPRESAS. Una lectura por un id que viene de la PETICIÓN,
 * comprobada solo con eso, deja ver la fila de alguien de otra empresa a quien conozca el UUID.
 * Es el hallazgo H2, y `getContratoDocumento` era el único sitio alcanzable navegando.
 *
 * El patrón tiene 45 apariciones en 22 archivos y hasta hoy NADIE las contaba. Una nueva se agrega
 * sin que nada se entere — que es exactamente lo que le pasó a `padron-actions.ts`, que declaraba
 * dos apariciones y tenía tres, hasta que `ARCHIVOS_EXENTOS` empezó a contar.
 *
 * ── Por qué los comentarios SE QUITAN acá y NO en lib/empresas/tablas.test.ts ──
 *
 * Acá se quitan, que es la convención del repositorio para los tests estructurales: un
 * `// alcanzaA(...)` comentado no ejecuta nada, y contarlo infla el censo con sitios que no
 * existen. Es el error que este repositorio ya cometió tres veces con greps que un comentario
 * satisfacía.
 *
 * `tablas.test.ts` hace lo contrario A PROPÓSITO, y conviene no «corregirlo»: ahí la mención en
 * prosa de `.from('employees')` dentro del comentario de cabecera de `lib/empresas/cliente.ts` ES
 * la aparición que su exención tapa, y su propio comentario lo explica. Son dos instrumentos
 * distintos: uno cuenta lo que se EJECUTA, el otro cuenta lo que un guardián textual VE.
 *
 * ── Qué NO mide este instrumento ──
 *
 * Cuenta llamadas DIRECTAS a `alcanzaA(`. Un chequeo envuelto en un helper no aparece: por ejemplo
 * `tareaDelAlcance` (procesos-actions.ts) resuelve el proceso con `getProceso(alcance, ámbito, …)`
 * y nunca escribe `alcanzaA(`, así que `completarTarea` y `desmarcarTarea` no están en el censo —
 * y no deberían estar, porque sí llevan ámbito. Por eso el conteo de deuda es un PISO, no el total
 * del PR 2. Dice cuánto falta de ESTA clase, no cuánto falta en total.
 */

const DIRS = ['lib/rrhh', 'app/portales/rrhh', 'components/rrhh']

/** Sin comentarios: lo que un comentario nombre no lo ejecuta nadie. */
function sinComentarios(codigo: string): string {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '')
}

async function archivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await archivosTs(ruta)))
    else if (
      (e.name.endsWith('.ts') || e.name.endsWith('.tsx')) &&
      !e.name.endsWith('.test.ts') &&
      !e.name.endsWith('.test.tsx') &&
      !esCopiaDeConflicto(e.name)
    ) {
      salida.push(ruta.split(/[\\/]/).join('/'))
    }
  }
  return salida
}

/** Ruta → cuántas llamadas directas a `alcanzaA(` tiene, ya sin comentarios. La definición no cuenta. */
async function medidas(): Promise<Map<string, number>> {
  const conteo = new Map<string, number>()
  for (const dir of DIRS) {
    for (const ruta of await archivosTs(dir)) {
      const codigo = sinComentarios(await readFile(ruta, 'utf8'))
      // La declaración de la propia función no es un uso. Se descuenta en su archivo, no en el total.
      const usos = (codigo.match(/\balcanzaA\(/g) ?? []).length
        - (codigo.match(/export function alcanzaA\(/g) ?? []).length
      if (usos > 0) conteo.set(ruta, usos)
    }
  }
  return conteo
}

describe('el censo de lecturas comprobadas solo por alcance', () => {
  it('el recorrido de DIRS encuentra archivos en cada directorio', async () => {
    // Separada a propósito, con el mismo razonamiento que lib/empresas/tablas.test.ts: si un
    // directorio estuviera mal escrito, su lista sale vacía, los bucles de abajo no iteran y todo
    // pasa sin haber leído un solo archivo.
    for (const dir of DIRS) {
      expect((await archivosTs(dir)).length, `${dir} no aporta archivos al recorrido`).toBeGreaterThan(0)
    }
  })

  it('el censo declara exactamente lo que se mide, archivo por archivo', async () => {
    const medido = [...(await medidas())].map(([r, n]) => `${r}: ${n}`).sort()
    // Un archivo puede tener entradas de varias categorías (desempeno-actions.ts tiene una (a) y
    // seis (c)): lo que se compara con lo medido es la SUMA por ruta.
    const porRuta = new Map<string, number>()
    for (const e of LECTURAS_SOLO_POR_ALCANCE) {
      porRuta.set(e.ruta, (porRuta.get(e.ruta) ?? 0) + e.apariciones)
    }
    const declarado = [...porRuta].map(([r, n]) => `${r}: ${n}`).sort()

    // Se comparan los dos objetos enteros y no una aserción por archivo: así el mensaje de fallo
    // muestra de una sola vez cuál se movió y en cuánto. Es el molde de ARCHIVOS_EXENTOS.
    expect(
      medido,
      'el censo de lib/rrhh/alcance-sin-ambito.ts se desfasó del código. Una aparición nueva sin ' +
        'declarar es una lectura que nadie clasificó: puede ser legítima (a)/(b) o deuda (c), y ' +
        'la diferencia es justamente lo que este archivo existe para no perder de vista.',
    ).toEqual(declarado)
  })

  it('la suma declarada da la línea base', async () => {
    const suma = LECTURAS_SOLO_POR_ALCANCE.reduce((t, e) => t + e.apariciones, 0)
    expect(suma, 'la suma de las apariciones declaradas').toBe(LINEA_BASE)

    const medido = [...(await medidas()).values()].reduce((t, n) => t + n, 0)
    expect(medido, 'lo medido en el código').toBe(LINEA_BASE)
  })

  it('cada entrada dice en qué categoría cae y por qué, en prosa', () => {
    for (const e of LECTURAS_SOLO_POR_ALCANCE) {
      expect(['a', 'b', 'c'], `${e.ruta}: categoría desconocida`).toContain(e.categoria)
      // Un motivo de dos palabras es un motivo que nadie escribió. Si no se puede explicar en dos
      // líneas, la categoría es (c): así lo dice la cabecera del módulo.
      expect(e.porQue.length, `${e.ruta}: el motivo está a medias`).toBeGreaterThan(40)
      expect(e.apariciones, `${e.ruta}: una entrada de cero apariciones sobra`).toBeGreaterThan(0)
    }
  })

  it('ninguna ruta repite categoría', () => {
    // Una ruta puede aparecer hasta tres veces, una por categoría. Dos entradas de la MISMA ruta y
    // la MISMA categoría son una lista que se editó dos veces sin leerse.
    const claves = LECTURAS_SOLO_POR_ALCANCE.map(e => `${e.ruta}#${e.categoria}`)
    expect(claves.length, 'hay una ruta con la misma categoría declarada dos veces').toBe(new Set(claves).size)
  })

  it('las tres categorías están representadas', () => {
    // Si alguna quedara vacía, lo más probable es que se hayan colapsado entradas al editar — y el
    // número que importa, el de (c), se vuelve incomparable con el de ayer.
    for (const cat of ['a', 'b', 'c'] as const) {
      expect(
        LECTURAS_SOLO_POR_ALCANCE.some(e => e.categoria === cat),
        `no quedó ninguna entrada de categoría (${cat})`,
      ).toBe(true)
    }
  })

  it('la deuda del PR 2 es la suma de las (c), y se exporta para poder medirla bajar', () => {
    const suma = LECTURAS_SOLO_POR_ALCANCE
      .filter(e => e.categoria === 'c')
      .reduce((t, e) => t + e.apariciones, 0)
    expect(
      suma,
      'DEUDA_DEL_PR_2 tiene que ser la suma de las apariciones de categoría (c). Ese número ' +
        'bajando es la única forma honesta de medir el avance del PR 2 en esta clase de lectura.',
    ).toBe(DEUDA_DEL_PR_2)
  })

  it('un alcanzaA en un comentario NO entra en el censo', () => {
    // La convención, comprobada y no prometida: si `sinComentarios` dejara de funcionar, el censo
    // se podría inflar con prosa y el conteo de deuda dejaría de significar nada.
    const soloComentarios = sinComentarios([
      '// if (!alcanzaA(alcance, id)) return null',
      '/** Antes esto hacía alcanzaA(alcance, employeeId). */',
      'const x = 1',
    ].join('\n'))
    expect((soloComentarios.match(/\balcanzaA\(/g) ?? []).length).toBe(0)

    // Y el positivo, para que el negativo no pase por un regex roto.
    const real = 'if (!alcanzaA(alcance, employeeId)) return null'
    expect((sinComentarios(real).match(/\balcanzaA\(/g) ?? []).length).toBe(1)
  })

  it('la cabecera de alcance.ts advierte que alcanzaA no filtra por empresa', async () => {
    // Es el comentario que le habría ahorrado H2 a quien escribió la ruta de impresión. Si alguien
    // lo borra, este test lo dice.
    const fuente = await readFile('lib/rrhh/alcance.ts', 'utf8')
    expect(fuente).toContain('NO es un filtro de empresa')
    expect(fuente).toContain('alcance-sin-ambito.ts')
  })
})
