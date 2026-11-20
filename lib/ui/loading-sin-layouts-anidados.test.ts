import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * Un `loading.tsx` no puede estar por encima de un `layout.tsx` anidado.
 *
 * Next envuelve en un Suspense todo lo que cuelga del segmento del `loading.tsx`, y eso incluye los
 * `layout.tsx` de los segmentos de abajo. Esos layouts son los guards de cada portal: hacen `await`
 * de la sesión y `redirect()` si no hay permiso. Con un `loading.tsx` encima, la respuesta ya salió
 * con 200 y el esqueleto pintado cuando el guard decide redirigir, así que quien no tiene permiso
 * ve un destello de esqueleto en lugar de recibir el 307. En la raíz, además, el esqueleto
 * aparecería un instante sobre la pantalla de login.
 *
 * El `loading.tsx` va en el segmento que ya tiene su propio layout (o en uno sin layouts debajo):
 * ahí el layout queda por encima del Suspense y el guard resuelve antes de pintar nada.
 */
const RAIZ = path.join(process.cwd(), 'app')

function recorrer(dir: string, acc: { loadings: string[]; layouts: string[] } = { loadings: [], layouts: [] }) {
  for (const nombre of readdirSync(dir)) {
    // Ver lib/copias-de-conflicto.ts: un `loading-NEFI-PC.tsx` no es una pantalla de carga
    // del proyecto, y una carpeta copiada tampoco hay que recorrerla.
    if (esCopiaDeConflicto(nombre)) continue
    const ruta = path.join(dir, nombre)
    if (statSync(ruta).isDirectory()) { recorrer(ruta, acc); continue }
    if (nombre === 'loading.tsx') acc.loadings.push(dir)
    if (nombre === 'layout.tsx') acc.layouts.push(dir)
  }
  return acc
}

describe('loading.tsx y layouts anidados', () => {
  it('ningún loading.tsx tiene un layout.tsx en un segmento de abajo', () => {
    const { loadings, layouts } = recorrer(RAIZ)
    const rel = (d: string) => path.relative(process.cwd(), d).split(path.sep).join('/')
    const culpables = loadings.flatMap(l =>
      layouts
        .filter(ly => ly !== l && ly.startsWith(l + path.sep))
        .map(ly => `${rel(l)}/loading.tsx envuelve a ${rel(ly)}/layout.tsx`),
    )
    expect(culpables).toEqual([])
  })
})
