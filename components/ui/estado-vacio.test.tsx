// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { UserX } from 'lucide-react'
import { EstadoVacio } from './estado-vacio'

describe('EstadoVacio', () => {
  it('muestra título, texto y acción', () => {
    render(
      <EstadoVacio icono={UserX} titulo="No hay colaboradores" texto="Prueba con otro filtro."
                   accion={<button>Limpiar</button>} />,
    )
    expect(screen.getByText('No hay colaboradores')).toBeInTheDocument()
    expect(screen.getByText('Prueba con otro filtro.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Limpiar' })).toBeInTheDocument()
  })

  it('con solo el título no deja párrafos ni contenedores de acción vacíos', () => {
    const { container } = render(<EstadoVacio icono={UserX} titulo="Nada por aquí" />)
    expect(screen.getByText('Nada por aquí')).toBeInTheDocument()
    expect(container.querySelectorAll('p')).toHaveLength(1)
    expect(container.querySelector('[data-accion]')).toBeNull()
  })

  it('el icono es decorativo (aria-hidden)', () => {
    const { container } = render(<EstadoVacio icono={UserX} titulo="X" />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('acepta un className extra sin perder el estilo base', () => {
    const { container } = render(<EstadoVacio icono={UserX} titulo="X" className="mt-4" />)
    expect(container.firstElementChild).toHaveClass('mt-4', 'bg-ink-0', 'rounded-md')
  })
})
