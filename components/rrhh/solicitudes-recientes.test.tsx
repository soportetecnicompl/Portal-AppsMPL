// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { SolicitudesRecientes } from './solicitudes-recientes'
import type { SolicitudReciente } from '@/lib/rrhh/solicitudes-recientes'

const sol = (o: Partial<SolicitudReciente>): SolicitudReciente => ({
  id: 'x', tipo: 'vacaciones', estado: 'pendiente', desde: '2026-12-15', hasta: '2026-12-19',
  dias_habiles: 5, created_at: '2026-12-01', ...o,
})

describe('SolicitudesRecientes', () => {
  it('sin solicitudes no pinta nada', () => {
    const { container } = render(<SolicitudesRecientes solicitudes={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('cada fila lleva el tipo, el rango, los días y el estado', () => {
    render(<SolicitudesRecientes solicitudes={[
      sol({ id: 'a' }),
      sol({ id: 'b', tipo: 'home_office', estado: 'aprobada', desde: '2026-12-22', hasta: '2026-12-22', dias_habiles: 1 }),
    ]} />)
    const tabla = screen.getByRole('table')
    expect(within(tabla).getAllByRole('row')).toHaveLength(2)
    expect(within(tabla).getByText('15–19 dic', { exact: false })).toBeInTheDocument()
    expect(within(tabla).getByText('5 días')).toBeInTheDocument()
    expect(within(tabla).getByText('1 día')).toBeInTheDocument()
    expect(within(tabla).getByText('Pendiente')).toHaveClass('bg-warning-10')
    expect(within(tabla).getByText('Aprobada')).toHaveClass('bg-success-10')
  })

  it('enlaza al historial completo', () => {
    render(<SolicitudesRecientes solicitudes={[sol({})]} />)
    expect(screen.getByRole('link', { name: /Ver todo/ })).toHaveAttribute('href', '/portales/rrhh/mis-vacaciones')
  })

  it('una solicitud por horas, sin días hábiles, no inventa un número', () => {
    render(<SolicitudesRecientes solicitudes={[sol({ dias_habiles: null, tipo: 'salida_trabajo', estado: 'registrada' })]} />)
    expect(screen.queryByText(/días?$/)).toBeNull()
    expect(screen.getByText('Registrada')).toBeInTheDocument()
  })
})
