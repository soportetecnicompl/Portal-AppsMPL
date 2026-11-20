import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El cierre del Incremento 3, PR 1: ninguna consulta a las seis tablas de ausencias sale sin ámbito.
 *
 * `lib/empresas/tablas.test.ts` ya recorre `lib/rrhh`, `app`, etc. y denuncia un `.from('<tabla>')`
 * directo en un archivo no exento. Este test agrega dos cosas que aquel no hace:
 *  - nombra los 20 archivos que SÍ tenían esas consultas cuando arrancó el PR, para que ninguno se
 *    pueda perder de vista (si alguien renombra uno, el test falla en vez de dejar de mirarlo);
 *  - mira también `components/`, que el guardián general no recorre, y acepta cualquier forma de
 *    comillas o salto de línea entre `.from(` y el nombre de la tabla.
 *
 * Los COMENTARIOS se descartan antes de buscar: un docstring que cuenta lo que había antes no es una
 * consulta.
 */

const TABLAS = [
  'rrhh_ausencias',
  'rrhh_solicitudes',
  'rrhh_incapacidades',
  'rrhh_periodos_vacaciones',
  'rrhh_comentarios',
  'rrhh_avisos_enviados',
] as const

/** Los 20 archivos con consultas a las seis tablas en `d35ad7d`, antes de este PR. */
const ARCHIVOS_DEL_DOMINIO = [
  'app/portales/rrhh/vacaciones/carga/page.tsx',
  'lib/rrhh/avisos-server.ts',
  'lib/rrhh/boleta-actions.ts',
  'lib/rrhh/buscador-server.ts',
  'lib/rrhh/comentarios-actions.ts',
  'lib/rrhh/comentarios-server.ts',
  'lib/rrhh/incapacidades-actions.ts',
  'lib/rrhh/incapacidades-server.ts',
  'lib/rrhh/pendientes-server.ts',
  'lib/rrhh/permisos-guiado/ausencias-server.ts',
  'lib/rrhh/permisos-guiado/etapas-server.ts',
  'lib/rrhh/permisos-guiado/eventos-server.ts',
  'lib/rrhh/permisos-guiado/guiadas-actions.ts',
  'lib/rrhh/permisos-guiado/guiadas-server.ts',
  'lib/rrhh/permisos-guiado/pendientes.ts',
  'lib/rrhh/saldo-server.ts',
  'lib/rrhh/solicitudes-actions.ts',
  'lib/rrhh/solicitudes.ts',
  'lib/rrhh/tramites/permiso-server.ts',
  'lib/rrhh/tramites/tramites-actions.ts',
] as const

/** Sin comentarios de línea ni de bloque. Línea por línea, para que CRLF no cambie nada. */
const codigo = (texto: string) => texto.split(/\r?\n/)
  .filter(l => {
    const t = l.trimStart()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

/** `.from(` seguido, con espacios o saltos de por medio, de cualquier comilla y el nombre de una de las seis. */
const CONSULTA_DIRECTA = new RegExp(`\\.from\\(\\s*['"\`](${TABLAS.join('|')})['"\`]`)

// Asíncrono a propósito: son más de 400 archivos y este caso corre junto con ~300 archivos de test en
// paralelo. Con `readFileSync` el recorrido bloqueaba el hilo y se pasaba del timeout de 5 s en 2 de
// cada 7 corridas de la suite completa (aislado nunca fallaba). Mismo patrón que `tablas.test.ts`.
async function archivos(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const porEntrada = await Promise.all(entradas.map(async e => {
    // Ver lib/copias-de-conflicto.ts: una copia de OneDrive de un archivo de antes del
    // PR 1 todavía tiene las consultas sin ámbito, y este guardián la denunciaría como
    // código vivo.
    if (esCopiaDeConflicto(e.name)) return []
    const ruta = join(dir, e.name)
    if (e.isDirectory()) return archivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta.replace(/\\/g, '/')] : []
  }))
  return porEntrada.flat()
}

describe('las seis tablas de ausencias solo se consultan con ámbito', () => {
  for (const ruta of ARCHIVOS_DEL_DOMINIO) {
    it(`${ruta} no consulta ninguna de las seis con .from() directo`, () => {
      const texto = codigo(readFileSync(ruta, 'utf8'))
      expect(texto).not.toMatch(CONSULTA_DIRECTA)
    })
  }

  it('el recorrido de lib, app y components encuentra archivos y ninguno consulta las seis directo', async () => {
    const rutas = (await Promise.all(['lib', 'app', 'components'].map(archivos))).flat()
    expect(rutas.length, 'el recorrido no encontró archivos').toBeGreaterThan(100)

    // El envoltorio es el único lugar donde `.from(nombre)` es correcto por definición.
    const aRevisar = rutas.filter(r => r !== 'lib/empresas/cliente.ts')
    const contenidos = await Promise.all(aRevisar.map(async r => [r, await readFile(r, 'utf8')] as const))
    const infracciones = contenidos
      .filter(([, texto]) => CONSULTA_DIRECTA.test(codigo(texto)))
      .map(([ruta]) => ruta)
    expect(infracciones).toEqual([])
  })
})
