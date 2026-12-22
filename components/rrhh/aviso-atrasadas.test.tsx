// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AvisoAtrasadas } from './aviso-atrasadas'

describe('AvisoAtrasadas', () => {
  it('lleva al grupo «Con jefatura» de la bandeja y cuenta en singular y en plural', () => {
    const { rerender } = render(<AvisoAtrasadas cantidad={1} />)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/portales/rrhh/vacaciones?grupo=jefatura')
    expect(screen.getByText('1 solicitud atrasada')).toBeInTheDocument()
    rerender(<AvisoAtrasadas cantidad={4} />)
    expect(screen.getByText('4 solicitudes atrasadas')).toBeInTheDocument()
  })
  it('sin atrasadas, o sin poder contarlas, no dice nada', () => {
    const { container, rerender } = render(<AvisoAtrasadas cantidad={0} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<AvisoAtrasadas cantidad={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
