import { describe, it, expect } from 'vitest'
import { siguientePestana } from './pestanas'

const TRES = ['detalle', 'comentarios', 'editar'] as const

describe('siguientePestana', () => {
  it('la flecha derecha avanza', () => {
    expect(siguientePestana(TRES, 'detalle', 'ArrowRight')).toBe('comentarios')
  })

  it('la flecha izquierda retrocede', () => {
    expect(siguientePestana(TRES, 'comentarios', 'ArrowLeft')).toBe('detalle')
  })

  it('desde la última, la derecha vuelve a la primera', () => {
    expect(siguientePestana(TRES, 'editar', 'ArrowRight')).toBe('detalle')
  })

  it('desde la primera, la izquierda va a la última', () => {
    expect(siguientePestana(TRES, 'detalle', 'ArrowLeft')).toBe('editar')
  })

  it('Home va a la primera y End a la última', () => {
    expect(siguientePestana(TRES, 'comentarios', 'Home')).toBe('detalle')
    expect(siguientePestana(TRES, 'comentarios', 'End')).toBe('editar')
  })

  it('las teclas que no navegan devuelven null', () => {
    for (const k of ['Enter', ' ', 'Tab', 'a', 'ArrowUp', 'Escape']) {
      expect(siguientePestana(TRES, 'detalle', k)).toBeNull()
    }
  })

  it('con una sola pestaña siempre se queda en ella', () => {
    const una = ['detalle'] as const
    expect(siguientePestana(una, 'detalle', 'ArrowRight')).toBe('detalle')
    expect(siguientePestana(una, 'detalle', 'ArrowLeft')).toBe('detalle')
  })

  it('con la lista vacía devuelve null en vez de romperse', () => {
    expect(siguientePestana([], 'detalle', 'ArrowRight')).toBeNull()
  })

  it('si la activa no está en la lista, la derecha arranca en la primera', () => {
    // indexOf da -1; sin cuidado, (-1 + 1) % 3 = 0 sería correcto por casualidad,
    // pero la izquierda daría (-1 - 1 + 3) % 3 = 1, que se salta la primera.
    expect(siguientePestana(TRES, 'inexistente', 'ArrowRight')).toBe('detalle')
    expect(siguientePestana(TRES, 'inexistente', 'ArrowLeft')).toBe('detalle')
  })

  it('recorrer dos o tres pestañas envuelve donde corresponde', () => {
    const dos = ['asignaciones', 'historial'] as const
    expect(siguientePestana(dos, 'historial', 'ArrowRight')).toBe('asignaciones')
    expect(siguientePestana(dos, 'asignaciones', 'ArrowLeft')).toBe('historial')
  })
})
