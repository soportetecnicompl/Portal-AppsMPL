import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El procedimiento de vuelta atrás nombra todos los reversos que existen, y vive donde se encuentra.
 *
 * Un archivo `reverso-*.sql` que el procedimiento no nombra es un archivo que no existe el día que
 * hace falta: nadie va a ponerse a leer `supabase/migrations/` a las once de la noche con el portal
 * caído. Y al revés: un procedimiento que nombra un reverso borrado manda a pegar un archivo que
 * no está.
 *
 * También se vigila que `ROLLBACK.md` siga en la RAÍZ. Antes esto vivía en la línea 1710 de
 * `PENDIENTES.md`, que tiene 1835 líneas, y por eso no lo encontraba nadie.
 */

const RAIZ = process.cwd()
const DIR = join(RAIZ, 'supabase', 'migrations')
const doc = readFileSync(join(RAIZ, 'ROLLBACK.md'), 'utf8')

// El filtro de copias de OneDrive: una `reverso-...-NEFI-PC.sql` no es un reverso del proyecto,
// y este guardián exigiría que ROLLBACK.md la nombrara. Ver lib/copias-de-conflicto.ts.
const reversos = readdirSync(DIR)
  .filter(f => /^reverso-.+\.sql$/.test(f) && !esCopiaDeConflicto(f))
  .sort()

/**
 * Cada trampa ARMADA, con los dos archivos que la acompañan y el commit donde empieza a morder.
 * Los tres datos viven en secciones distintas del procedimiento y se desincronizan por separado,
 * que es justo lo que pasó: el 2026-11-30 se armó la del expediente, se escribió su fila en la
 * tabla y su caso en «Qué hacer», y «Al volver adelante» se quedó con la lista de dos de antes.
 *
 * - `vuelta`: lo que se pega ANTES de revertir, para reponer el default.
 * - `ida`: lo que se pega al volver adelante, para volver a quitarlo. Saltárselo deja el default
 *   puesto para siempre, que es la puerta que el NOT NULL vino a cerrar.
 * - `desde`: el commit a partir del cual volver atrás es seguro. Es el dato que decide un rollback
 *   a las once de la noche y el que la tarea E5 usa como corte.
 *
 * Cuando se arme la cuarta (la del PR 2B, `20261130000001`), acá va su renglón y los casos de
 * abajo empiezan a exigirla en las tres secciones a la vez.
 */
const TRAMPAS = [
  {
    trampa: '**Expediente de RRHH**',
    desde: 'ca31a54',
    vuelta: '20261121000001_rrhh_expediente_empresa.sql',
    ida: '20261121000002_rrhh_expediente_empresa_quitar_default.sql',
  },
  {
    trampa: '**Ausencias de RRHH**',
    desde: 'f054108',
    vuelta: 'reverso-20261101000001_reponer_default_empresa.sql',
    ida: '20261101000001_rrhh_ausencias_empresa_quitar_default.sql',
  },
  {
    trampa: '**IT Manager**',
    desde: 'b2690d7',
    vuelta: 'reverso-20260911000001_reponer_empresa_it_manager.sql',
    ida: '20260911000001_multiempresa_drop_licenses_company.sql',
  },
] as const

/** El texto de una sección, de su encabezado `##` al siguiente. */
function seccion(titulo: string): string {
  const abre = doc.indexOf(titulo)
  expect(abre, `no se encontró la sección «${titulo}» en ROLLBACK.md`).toBeGreaterThan(-1)
  const cierra = doc.indexOf('\n## ', abre + titulo.length)
  return doc.slice(abre, cierra === -1 ? undefined : cierra)
}

describe('el procedimiento de vuelta atrás', () => {
  it('hay reversos de verdad', () => {
    // Sin esto, lo de abajo pasaría por vacío el día que alguien renombre los archivos.
    expect(reversos.length).toBeGreaterThan(0)
  })

  it('ROLLBACK.md nombra todos los reversos que existen', () => {
    const sinNombrar = reversos.filter(r => !doc.includes(r))
    expect(
      sinNombrar,
      `estos reversos existen y ROLLBACK.md no los nombra:\n${sinNombrar.join('\n')}\n\n` +
        `Un reverso que el procedimiento no nombra no existe cuando hace falta.`,
    ).toEqual([])
  })

  it('ROLLBACK.md no manda a pegar NINGÚN .sql que ya no está', () => {
    // Antes esto miraba solo `reverso-*.sql`, y por eso no podía fallar por la trampa que se armó
    // el 2026-11-30: su archivo de vuelta no es un reverso, es la migración de ida
    // `20261121000001_rrhh_expediente_empresa.sql`, cuyo paso 7 repone el default. Con el regex
    // viejo, escribir mal ese nombre —o apuntar al archivo OPUESTO, el de quitar el default— dejaba
    // el guardián en verde y al operador pegando un archivo que no existe, o el que no es.
    const nombrados = [...new Set(doc.match(/[A-Za-z0-9_-]+\.sql/g) ?? [])]
    const existen = new Set(readdirSync(DIR))
    const fantasmas = nombrados.filter(n => !existen.has(n))
    expect(
      fantasmas,
      `ROLLBACK.md nombra archivos .sql que no están en supabase/migrations/:\n${fantasmas.join('\n')}\n\n` +
        `A las once de la noche, con el portal caído, nadie descubre un nombre mal escrito: lo pega.`,
    ).toEqual([])
  })

  it('nombra las trampas y el segundo filo de la de IT Manager', () => {
    // La de IT Manager existe desde 2026-09-11 y estuvo sin escribir hasta el 2026-11-21: el
    // procedimiento describía solo la mitad del peligro.
    expect(doc).toContain('20261101000001')
    expect(doc).toContain('20260911000001')
    // La del expediente se armó el 2026-11-30, al correr el quitar-default tras el deploy del PR 2A.
    expect(doc).toContain('20261121000002')
    // Y el segundo filo de la de IT Manager, que un reverso de defaults no arregla.
    expect(doc).toContain('licenses.company')
  })

  it('la TABLA tiene una fila por trampa armada, y las nombra', () => {
    // Buscar el número en cualquier parte del documento no sirve para esto: `20261121000002`
    // aparece también en su sección de detalle, que existe desde antes de que la trampa se
    // armara, así que un `toContain` suelto seguiría en verde con la fila borrada de la tabla.
    // Una trampa que no está en la tabla no se ve a las once de la noche: es el modo de fallo que
    // este archivo documenta y que ya costó diez semanas una vez.
    const abre = doc.indexOf('## Las tres trampas')
    const cierra = doc.indexOf('## Qué hacer')
    expect(abre, 'no se encontró el encabezado de la tabla de trampas').toBeGreaterThan(-1)
    expect(cierra, 'no se encontró la sección «Qué hacer», que cierra la tabla').toBeGreaterThan(abre)

    const filas = doc.slice(abre, cierra).split('\n').filter(l => l.startsWith('| **'))
    expect(
      filas.map(l => l.split('|')[1].trim()),
      'la tabla de trampas no tiene exactamente las tres armadas. Si se armó una cuarta, va acá y ' +
        'el número de este caso sube; si una dejó de existir, baja. Lo que no se hace es dejarla fuera.',
    ).toEqual(TRAMPAS.map(t => t.trampa))

    // Y la columna «Desde», que es el dato que decide el rollback: mirar solo los nombres dejaba
    // cambiar el commit pivote sin que nada se pusiera rojo, y un pivote movido convierte este
    // documento en una garantía falsa justo en el renglón que alguien lee para decidir.
    for (const [i, t] of TRAMPAS.entries()) {
      expect(
        filas[i],
        `la fila de ${t.trampa} no nombra su commit \`${t.desde}\`, que es desde dónde volver ` +
          `atrás es seguro. Es el mismo corte que usa la tarea E5.`,
      ).toContain(t.desde)
    }
  })

  it('«Qué hacer» nombra el archivo de VUELTA de cada trampa armada', () => {
    // El caso 2 («a cualquier commit anterior a ca31a54») es el primero que toca cualquiera que
    // revierta un solo deploy, y lo único que lo hace útil es el nombre del archivo que repone el
    // default. Reescribir ese caso para que diga «no hay que hacer nada» —que es lo que decía
    // hasta el 2026-11-30— no ponía rojo a nada.
    const texto = seccion('## Qué hacer')
    const ausentes = TRAMPAS.filter(t => !texto.includes(t.vuelta))
    expect(
      ausentes.map(t => `${t.trampa} → ${t.vuelta}`),
      `«Qué hacer, según hasta dónde volvés» no dice con qué archivo se repone el default de estas ` +
        `trampas. Sin ese nombre, el procedimiento describe el peligro y no lo resuelve.`,
    ).toEqual([])
  })

  it('«Al volver adelante» nombra el archivo de IDA de cada trampa armada', () => {
    // Esta es la que falló de verdad: la lista nació con dos trampas y no se tocó el día que se
    // armó la tercera. Quien volviera adelante pegaba dos migraciones, daba el rollback por
    // cerrado, y las cinco tablas del expediente se quedaban con el default puesto para siempre.
    const texto = seccion('## Al volver adelante')
    const ausentes = TRAMPAS.filter(t => !texto.includes(t.ida))
    expect(
      ausentes.map(t => `${t.trampa} → ${t.ida}`),
      `«Al volver adelante» no manda volver a quitar el default de estas trampas. Un default que ` +
        `se queda puesto no rompe nada y no avisa: deja pasar en silencio toda escritura que se ` +
        `olvide de la empresa, que es justo lo que el NOT NULL vino a cerrar.`,
    ).toEqual([])
  })

  it('los reversos quedan fuera de lo que la CLI aplica como migración', () => {
    // `scripts/pruebas/db.mjs` aplica `/^\d+_.+\.sql$/`. Un reverso que empezara con un número se
    // aplicaría solo en cada reconstrucción de la base de pruebas, deshaciendo la migración que
    // revierte, y nadie entendería por qué.
    const colados = reversos.filter(r => /^\d+_/.test(r))
    expect(colados, 'un reverso no puede empezar con un número').toEqual([])
  })

  it('dice cómo se comprobó, y no solo qué hacer', () => {
    // Un procedimiento de rollback que nadie ejercitó es una hipótesis.
    expect(doc).toMatch(/Cómo sé que esto funciona/i)
  })
})
