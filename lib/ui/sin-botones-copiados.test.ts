import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { buscarRecetas } from './receta-boton'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * Nadie vuelve a copiar la receta del botón azul: se usa `Button` (o `clasesBoton` para un enlace).
 *
 * Las exenciones declaran CUÁNTAS apariciones tapan y el guardián cuenta: una exención que tapa
 * más de lo declarado, o que ya no tapa nada, hace fallar el test.
 */
const EXENCIONES: Record<string, { cuantas: number; motivo: string }> = {
  'components/it-manager/costs-view.tsx': {
    cuantas: 1,
    motivo: 'selector de agrupación: estado activo condicional de una pestaña, no un botón',
  },
}

const RAIZ = process.cwd()
const CARPETAS = ['app', 'components']

function archivosTsx(dir: string): string[] {
  return readdirSync(dir).flatMap(nombre => {
    // Ver lib/copias-de-conflicto.ts: OneDrive deja copias con el nombre de la máquina
    // pegado al final, y este recorrido las leería como archivos del proyecto. Vale tanto
    // para archivos como para carpetas.
    if (esCopiaDeConflicto(nombre)) return []
    const ruta = path.join(dir, nombre)
    if (statSync(ruta).isDirectory()) return archivosTsx(ruta)
    return ruta.endsWith('.tsx') && !ruta.endsWith('.test.tsx') ? [ruta] : []
  })
}

describe('la receta del botón azul', () => {
  const hallazgos = new Map<string, number[]>()
  for (const carpeta of CARPETAS) {
    for (const ruta of archivosTsx(path.join(RAIZ, carpeta))) {
      const rel = path.relative(RAIZ, ruta).split(path.sep).join('/')
      if (rel === 'components/ui/button.tsx') continue
      const lineas = buscarRecetas(readFileSync(ruta, 'utf8'))
      if (lineas.length) hallazgos.set(rel, lineas)
    }
  }

  it('no está copiada a mano fuera de las exenciones', () => {
    const sobrantes = [...hallazgos].filter(([rel]) => !(rel in EXENCIONES))
    expect(sobrantes.map(([rel, l]) => `${rel}:${l.join(',')}`)).toEqual([])
  })

  it('cada exención tapa exactamente las apariciones que declara', () => {
    for (const [rel, { cuantas }] of Object.entries(EXENCIONES)) {
      expect({ rel, halladas: hallazgos.get(rel)?.length ?? 0 }).toEqual({ rel, halladas: cuantas })
    }
  })
})
