// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AccionesInicio } from './acciones-inicio'

const hrefs = () => screen.getAllByRole('link').map(a => a.getAttribute('href'))

describe('AccionesInicio', () => {
  it('pedir vacaciones va al flujo guiado, no a la bandeja de la jefatura', () => {
    render(<AccionesInicio puedeReportarIncapacidad puedeTramites />)
    expect(screen.getByText('Pedir vacaciones o un permiso').closest('a'))
      .toHaveAttribute('href', '/portales/rrhh/mis-vacaciones/nueva')
    expect(hrefs()).not.toContain('/portales/rrhh/vacaciones')
  })

  it('son cuatro acciones con todos los permisos', () => {
    render(<AccionesInicio puedeReportarIncapacidad puedeTramites />)
    expect(hrefs()).toEqual([
      '/portales/rrhh/mis-vacaciones/nueva',
      '/portales/rrhh/incapacidades',
      '/portales/rrhh/mis-tramites',
      '/portales/soporte',
    ])
  })

  it('quita lo que el permiso no deja, y no repite el menú', () => {
    render(<AccionesInicio puedeReportarIncapacidad={false} puedeTramites={false} />)
    expect(hrefs()).toEqual(['/portales/rrhh/mis-vacaciones/nueva', '/portales/soporte'])
  })
})
