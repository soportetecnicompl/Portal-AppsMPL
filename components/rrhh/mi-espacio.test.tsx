// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MiEspacio } from './mi-espacio'

const hrefs = () => screen.getAllByRole('link').map(a => a.getAttribute('href'))

describe('MiEspacio', () => {
  it('lleva directo a lo que un colaborador hace, incluido pedir soporte de TI', () => {
    render(<MiEspacio puedeReportarIncapacidad puedeTramites />)
    expect(hrefs()).toEqual(expect.arrayContaining([
      '/portales/rrhh/vacaciones',
      '/portales/rrhh/incapacidades',
      '/portales/rrhh/desempeno',
      '/portales/rrhh/mis-tramites',
      '/portales/soporte',
    ]))
    expect(screen.getByText('Solicitar vacaciones')).toBeInTheDocument()
    expect(screen.getByText('Pedir soporte de TI')).toBeInTheDocument()
  })

  it('las tarjetas con permiso se arman según quién mira', () => {
    render(<MiEspacio puedeReportarIncapacidad={false} puedeTramites={false} />)
    expect(hrefs()).not.toContain('/portales/rrhh/incapacidades')
    expect(hrefs()).not.toContain('/portales/rrhh/mis-tramites')
    expect(hrefs()).toContain('/portales/rrhh/mi-expediente')
  })

  it('la rejilla es ajustable', () => {
    render(<MiEspacio puedeReportarIncapacidad puedeTramites />)
    expect(screen.getByRole('group', { name: 'Tamaño de las tarjetas' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Orientación de las tarjetas' })).toBeInTheDocument()
  })
})
