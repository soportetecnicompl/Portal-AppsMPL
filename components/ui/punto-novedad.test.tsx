// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PuntoNovedad } from './punto-novedad'

describe('PuntoNovedad', () => {
  it('sin novedades no pinta nada', () => {
    const { container } = render(<PuntoNovedad />)
    expect(container).toBeEmptyDOMElement()
    const { container: c0 } = render(<PuntoNovedad novedades={0} />)
    expect(c0).toBeEmptyDOMElement()
  })

  it('un número inválido (negativo o NaN) tampoco lo pinta', () => {
    expect(render(<PuntoNovedad novedades={-2} />).container).toBeEmptyDOMElement()
    expect(render(<PuntoNovedad novedades={NaN} />).container).toBeEmptyDOMElement()
  })

  it('con novedades pinta el punto y lo dice a quien no lo ve', () => {
    render(<PuntoNovedad novedades={3} />)
    expect(screen.getByText('3 novedades')).toBeInTheDocument()
  })

  it('en singular dice "1 novedad"', () => {
    render(<PuntoNovedad novedades={1} />)
    expect(screen.getByText('1 novedad')).toBeInTheDocument()
  })

  it('sobre fondo de acento el punto es blanco', () => {
    const { container } = render(<PuntoNovedad novedades={1} sobreFondoDeAcento />)
    expect(container.firstElementChild).toHaveClass('bg-ink-0')
  })
})
