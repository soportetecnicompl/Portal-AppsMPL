import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El cierre del Incremento 3, PR 2A: ninguna consulta a las CINCO tablas del expediente sale sin
 * ámbito. Es el gemelo de `ambito-ausencias.test.ts`, que cerró el PR 1.
 *
 * `lib/empresas/tablas.test.ts` ya recorre `lib/rrhh`, `app`, etc. y denuncia un `.from('<tabla>')`
 * directo en un archivo no exento. Este test agrega tres cosas que aquel no hace:
 *  - nombra los 12 archivos que SÍ tenían esas consultas cuando arrancó el PR, para que ninguno se
 *    pueda perder de vista (si alguien renombra uno, el test falla en vez de dejar de mirarlo);
 *  - mira también `components/`, que el guardián general no recorre, y acepta cualquier forma de
 *    comillas o salto de línea entre `.from(` y el nombre de la tabla;
 *  - deja escrito, abajo, el único sitio del dominio donde la tabla viaja en una VARIABLE, que es
 *    justamente lo que ningún guardián textual puede ver.
 *
 * ── Por qué DOCE y no trece ──
 *
 * El plan decía trece. Medido en `8b727d8` (el padre de C-A1), el `git grep` de las cinco tablas
 * devuelve trece RUTAS, pero una es `lib/rrhh/solicitudes-actions.test.ts`, un archivo de test: los
 * archivos de producción eran doce. El decimotercero de abajo —la analítica— no aparecía en ese
 * grep por la razón de siempre: ahí la tabla nunca estuvo escrita.
 *
 * ── Los comentarios se descartan antes de buscar ──
 *
 * Convención del repo: un docstring que cuenta lo que había antes no es una consulta. Hoy eso no
 * cambia ningún resultado —medido: no queda ni una mención de `.from('<tabla>')` en comentarios de
 * `lib`, `app` ni `components`—, y se hace igual, porque la primera persona que escriba «antes esto
 * era `.from('rrhh_documentos')`» para explicar una migración no tiene por qué poner la suite en
 * rojo. Quitar comentarios solo puede evitar un rojo falso, nunca tapar una consulta viva.
 */

const TABLAS = [
  'rrhh_contratos',
  'rrhh_contratos_documento',
  'rrhh_documentos',
  'rrhh_movimientos',
  'rrhh_plantillas_contrato',
] as const

/** Los 12 archivos de producción con consultas a las cinco en `8b727d8`, antes de este PR. */
const ARCHIVOS_DEL_DOMINIO = [
  'lib/rrhh/actions.ts',
  'lib/rrhh/boleta-actions.ts',
  'lib/rrhh/catalogos.ts',
  'lib/rrhh/contratos-documento-actions.ts',
  'lib/rrhh/contratos-documento-server.ts',
  'lib/rrhh/documentos-actions.ts',
  'lib/rrhh/documentos-server.ts',
  'lib/rrhh/expediente-actions.ts',
  'lib/rrhh/expediente.ts',
  'lib/rrhh/tramites/constancia-server.ts',
  'lib/rrhh/tramites/tramites-actions.ts',
  'lib/rrhh/tramites/tramites-server.ts',
] as const

/** Sin comentarios de línea ni de bloque. Línea por línea, para que CRLF no cambie nada. */
const codigo = (texto: string) => texto.split(/\r?\n/)
  .filter(l => {
    const t = l.trimStart()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

/** `.from(` seguido, con espacios o saltos de por medio, de cualquier comilla y una de las cinco. */
const CONSULTA_DIRECTA = new RegExp(`\\.from\\(\\s*['"\`](${TABLAS.join('|')})['"\`]`)

// Asíncrono a propósito: son más de 400 archivos y este caso corre junto con ~300 archivos de test en
// paralelo. Con `readFileSync` el recorrido bloqueaba el hilo y se pasaba del timeout de 5 s en 2 de
// cada 7 corridas de la suite completa (aislado nunca fallaba). Mismo patrón que `tablas.test.ts`.
async function archivos(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const porEntrada = await Promise.all(entradas.map(async e => {
    // Ver lib/copias-de-conflicto.ts: una copia de OneDrive de un archivo de antes del
    // PR 2A todavía tiene las consultas sin ámbito, y este guardián la denunciaría como
    // código vivo.
    if (esCopiaDeConflicto(e.name)) return []
    const ruta = join(dir, e.name)
    if (e.isDirectory()) return archivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta.replace(/\\/g, '/')] : []
  }))
  return porEntrada.flat()
}

describe('las cinco tablas del expediente solo se consultan con ámbito', () => {
  for (const ruta of ARCHIVOS_DEL_DOMINIO) {
    it(`${ruta} no consulta ninguna de las cinco con .from() directo`, () => {
      const texto = codigo(readFileSync(ruta, 'utf8'))
      expect(texto).not.toMatch(CONSULTA_DIRECTA)
    })
  }

  it('el recorrido de lib, app y components encuentra archivos y ninguno consulta las cinco directo', async () => {
    const rutas = (await Promise.all(['lib', 'app', 'components'].map(archivos))).flat()
    expect(rutas.length, 'el recorrido no encontró archivos').toBeGreaterThan(100)

    // Se excluye por la misma razón que en `ambito-ausencias.test.ts`: es el único lugar donde un
    // `.from(<tabla>)` es correcto por definición. Para ESTAS cinco la exclusión hoy no tapa nada
    // —medido: el envoltorio consulta siempre por variable, `sb.from(nombre)`—, y se conserva para
    // que la regla sea una sola y no dos parecidas.
    const aRevisar = rutas.filter(r => r !== 'lib/empresas/cliente.ts')
    const contenidos = await Promise.all(aRevisar.map(async r => [r, await readFile(r, 'utf8')] as const))
    const infracciones = contenidos
      .filter(([, texto]) => CONSULTA_DIRECTA.test(codigo(texto)))
      .map(([ruta]) => ruta)
    expect(infracciones).toEqual([])
  })
})

describe('el decimotercer archivo: el que ningún guardián textual puede ver', () => {
  /**
   * `lib/rrhh/analitica/analitica-server.ts` lee las tres tablas de la foto —contratos entre
   * ellas— con el nombre de la tabla en una VARIABLE (hoy
   * `clienteConAmbito(ambito).tabla(tabla, columnas)`, antes `cliente.from(tabla)`), así que las
   * aserciones de arriba pasan sobre él POR
   * CONSTRUCCIÓN: pasaban antes de C-A6, con la lectura sin ámbito intacta. Un test que no puede
   * fallar no prueba nada, y decirlo en voz alta vale más que sumarlo a la lista de arriba y
   * contarlo como trece.
   *
   * Lo que sostiene ese archivo es otra cosa, y está medida donde se puede medir: el bloque
   * «los contratos se leen CON ámbito (C-A6)» de `analitica-server.test.ts` mira los filtros que
   * recibió la consulta (`eq:empresa_id`, y la lista explícita en consolidado). Acá solo queda el
   * recordatorio de que ese sitio existe.
   */
  it('la analítica no volvió a leer la foto por fuera del cliente con ámbito', () => {
    const texto = codigo(readFileSync('lib/rrhh/analitica/analitica-server.ts', 'utf8'))

    // El ancla cambió en C-B1 y se REPUSO, no se aflojó. C-A6 fijaba la cadena
    // `clienteConAmbito(ambito).tabla('rrhh_contratos'`, con la tabla escrita; cuando las otras dos
    // de la foto se migraron, las tres pasaron a un solo envoltorio y esa cadena dejó de existir.
    // Un `toContain` cuya aguja desaparece no falla por la razón que dice: falla por la cadena, y
    // manda a buscar el bug al código de producción. Lo que se afirma ahora es lo mismo en el
    // sitio nuevo.
    expect(texto).toContain('clienteConAmbito(ambito).tabla(tabla, columnas)')

    // Y que no quede NINGÚN camino sin ámbito, afirmado donde el compilador lo sostiene: el tipo se
    // deriva de la lista de verdad (`Exclude<…, TablaConEmpresa>`) y el `satisfies never[]` solo
    // compila mientras esa derivación sea vacía. Si alguien reemplaza el `Exclude` por una unión
    // escrita a mano, las dos líneas se van juntas y esto lo denuncia.
    expect(texto).toContain('type TablaSinAmbito = Exclude<TablaDeLaFoto, TablaConEmpresa>')
    expect(texto).toContain('satisfies never[]')
  })
})
