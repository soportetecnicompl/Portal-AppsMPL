import { describe, it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El otro guardián: `getEmpresas()` no lleva ámbito.
 *
 * `lib/empresas/queries.ts` tiene dos lecturas de `rrhh_empresas` que se parecen y no son lo
 * mismo. `getEmpresasDeUsuario()` devuelve las del usuario; **`getEmpresas()` devuelve TODAS**,
 * sin mirar ámbito, y existe porque el super admin las administra.
 *
 * La prueba de aislamiento del 2026-11-01 encontró a `getEmpresas()` en la pantalla de Catálogos
 * de RRHH: el resultado se pasaba entero a `CatalogosView`, que es un componente de cliente, así
 * que la razón social y el RTN de todas las empresas del grupo llegaban al navegador de cualquier
 * usuario de RRHH —incluido uno con una sola empresa—. En pantalla sólo se veía el conteo, lo que
 * hace que el escape sea invisible mirando la interfaz. Por eso se verifica sobre el fuente.
 *
 * La regla: fuera de `/portales/admin` (que es de super admin por definición), ninguna página
 * llama a `getEmpresas()`. Quien necesite la lista usa las `empresas` que ya devuelve el guard.
 *
 * Se comprueba la cadena en el archivo entero, sin recortar bloques: los tests que parten el
 * fuente por líneas fallaron solo en Windows por los CRLF.
 */

/** Las dos lecturas que no llevan ámbito. */
const LEE_TODAS = /getEmpresas(ParaAdmin)?\(/

/** Dónde SÍ puede aparecer, y por qué. Si agregás una, escribí el motivo. */
const EXENTOS: readonly { archivo: string; porque: string }[] = [
  {
    archivo: 'app/portales/admin/empresas/page.tsx',
    porque: 'Es el módulo que administra las empresas. Super admin: tiene que verlas todas.',
  },
  {
    archivo: 'app/portales/admin/usuarios/page.tsx',
    porque: 'Da acceso a empresas, así que necesita ofrecerlas todas. Super admin.',
  },
]

async function archivosTsx(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await archivosTsx(ruta)))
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

describe('getEmpresas() no se usa fuera de la administración de empresas', () => {
  it('el recorrido encuentra archivos (sin esto, el guardián aprueba sin leer nada)', async () => {
    const archivos = await archivosTsx('app')
    expect(archivos.length).toBeGreaterThan(20)
  })

  it('ninguna página fuera de los exentos llama a getEmpresas(', async () => {
    const exentos = new Set(EXENTOS.map(e => e.archivo))
    const infractores: string[] = []

    for (const ruta of await archivosTsx('app')) {
      const normalizada = ruta.split('\\').join('/')
      if (exentos.has(normalizada)) continue
      const fuente = await readFile(ruta, 'utf8')
      if (LEE_TODAS.test(fuente)) infractores.push(normalizada)
    }

    expect(infractores, 'usan getEmpresas() sin ámbito; usá las empresas del guard').toEqual([])
  })

  it('cada exención apunta a un archivo que existe y de verdad la usa', async () => {
    for (const { archivo } of EXENTOS) {
      const fuente = await readFile(archivo, 'utf8')
      expect(fuente, archivo).toMatch(LEE_TODAS)
    }
  })
})
