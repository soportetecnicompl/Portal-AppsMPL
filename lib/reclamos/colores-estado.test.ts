import { describe, it, expect } from 'vitest'
import { ESTADO_META } from './estados'

describe('colores de estado de reclamos', () => {
  it('salen de los tokens del sistema, no de la paleta cruda de Tailwind', () => {
    const cruda = /\b(?:bg|text|border)-(?:blue|amber|indigo|purple|green|red|gray|slate|zinc|emerald|yellow)-\d/
    for (const [estado, m] of Object.entries(ESTADO_META)) {
      expect(`${m.color} ${m.bg} ${m.dot}`, estado).not.toMatch(cruda)
    }
  })

  it('cada estado trae etiqueta, texto, fondo y punto', () => {
    expect(Object.keys(ESTADO_META)).toHaveLength(7)
    for (const m of Object.values(ESTADO_META)) {
      expect(m.label).not.toBe('')
      expect(m.color).toMatch(/^text-/)
      expect(m.bg).toMatch(/^bg-/)
      expect(m.dot).toMatch(/^bg-/)
    }
  })
})
