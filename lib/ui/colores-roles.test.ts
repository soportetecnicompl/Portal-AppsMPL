import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * Los colores de rol salen de los tokens de la plataforma, no de la paleta cruda de Tailwind
 * (red-50, blue-700…), que no es la de la marca y no sigue a un cambio de tokens.
 */
const CRUDA = /\b(bg|text|border|ring)-(red|green|blue|yellow|amber|emerald|gray|slate|indigo|purple|orange|sky|rose|pink)-\d{2,3}/

describe('colores de rol con tokens', () => {
  it('ROLE_COLORS define los 8 colores sin paleta cruda', () => {
    expect(Object.keys(ROLE_COLORS).sort()).toEqual(
      ['amber', 'blue', 'gray', 'green', 'orange', 'pink', 'purple', 'red'],
    )
    for (const [color, c] of Object.entries(ROLE_COLORS)) {
      expect(Object.values(c).join(' '), color).not.toMatch(CRUDA)
    }
  })

  it('las etiquetas de rol de cada portal tampoco usan paleta cruda', () => {
    for (const ruta of [
      'lib/it-manager/permissions.ts',
      'lib/reclamos/permissions.ts',
      'lib/polizas/permissions.ts',
      'lib/ordenes-trabajo/permissions.ts',
    ]) {
      expect(readFileSync(ruta, 'utf8'), ruta).not.toMatch(CRUDA)
    }
  })
})

describe('clases de color que existen', () => {
  const fuentes = (dir: string): string[] => readdirSync(dir).flatMap(n => {
    // Ver lib/copias-de-conflicto.ts: las copias de OneDrive no son código del proyecto.
    if (esCopiaDeConflicto(n)) return []
    const r = join(dir, n)
    if (n === 'node_modules' || n === '.next') return []
    if (statSync(r).isDirectory()) return fuentes(r)
    return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [r] : []
  })

  it('ninguna pantalla usa ink-20, ink-70 ni ink-80: la escala solo tiene 0, 10, 40, 60 y 100', () => {
    const mal = /\b(bg|text|border|ring)-ink-(20|70|80)\b/
    const culpables = ['app', 'components', 'lib'].flatMap(fuentes).filter(f => mal.test(readFileSync(f, 'utf8')))
    expect(culpables).toEqual([])
  })
})
