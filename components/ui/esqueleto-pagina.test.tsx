// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { EsqueletoPagina } from './esqueleto-pagina'

describe('EsqueletoPagina', () => {
  it.each(['lista', 'tablero', 'ficha'] as const)('la variante %s marca la región como ocupada y dice qué pasa', variante => {
    const { container } = render(<EsqueletoPagina variante={variante} />)
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Cargando información del portal…')).toHaveClass('sr-only')
  })

  it('sin variante usa la lista', () => {
    const { container } = render(<EsqueletoPagina />)
    expect(container.querySelectorAll('[data-fila]').length).toBeGreaterThan(0)
  })

  it('el tablero tiene tarjetas y la ficha tiene bloques, no filas', () => {
    const tablero = render(<EsqueletoPagina variante="tablero" />)
    expect(tablero.container.querySelectorAll('[data-tarjeta]').length).toBeGreaterThan(0)
    tablero.unmount()
    const ficha = render(<EsqueletoPagina variante="ficha" />)
    expect(ficha.container.querySelectorAll('[data-bloque]').length).toBeGreaterThan(0)
    expect(ficha.container.querySelectorAll('[data-fila]')).toHaveLength(0)
  })
})
