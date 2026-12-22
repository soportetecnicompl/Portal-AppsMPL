// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SeguimientoSolicitud } from './seguimiento-solicitud'

describe('SeguimientoSolicitud', () => {
  it('muestra los cuatro pasos y marca el actual', () => {
    render(<SeguimientoSolicitud estado="pendiente" />)
    expect(screen.getByRole('group', { name: 'Recorrido de la solicitud' }).textContent)
      .toBe('Enviada→Con tu jefe→Con RRHH→Lista')
    expect(screen.getByText('Con tu jefe').closest('[aria-current]')).toHaveAttribute('aria-current', 'step')
  })

  it('una aprobada termina en Lista sin paso actual', () => {
    const { container } = render(<SeguimientoSolicitud estado="aprobada" />)
    expect(container.querySelector('[aria-current]')).toBeNull()
  })

  it('una rechazada se corta con "No aprobada" y no llega a Lista', () => {
    render(<SeguimientoSolicitud estado="rechazada" />)
    expect(screen.getByText('No aprobada')).toBeInTheDocument()
    expect(screen.queryByText('Con tu jefe')).toBeNull()
  })

  it('una cancelada no pinta nada', () => {
    const { container } = render(<SeguimientoSolicitud estado="cancelada" />)
    expect(container).toBeEmptyDOMElement()
  })
})
