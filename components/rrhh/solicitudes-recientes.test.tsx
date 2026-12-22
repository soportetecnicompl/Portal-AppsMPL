// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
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

  it('cada solicitud lleva el tipo, el rango, los días y su recorrido de cuatro pasos', () => {
    render(<SolicitudesRecientes solicitudes={[
      sol({ id: 'a' }),
      sol({ id: 'b', tipo: 'home_office', estado: 'aprobada', desde: '2026-12-22', hasta: '2026-12-22', dias_habiles: 1 }),
    ]} />)
    expect(screen.getByText('15–19 dic', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('5 días', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('1 día', { exact: false })).toBeInTheDocument()
    expect(screen.getAllByLabelText('Recorrido de la solicitud')).toHaveLength(2)
  })

  it('enlaza a Vacaciones y permisos', () => {
    render(<SolicitudesRecientes solicitudes={[sol({})]} />)
    expect(screen.getByRole('link', { name: /Ver todas/ })).toHaveAttribute('href', '/portales/rrhh/mis-vacaciones')
  })

  it('una solicitud por horas, sin días hábiles, no inventa un número', () => {
    render(<SolicitudesRecientes solicitudes={[sol({ dias_habiles: null, tipo: 'salida_trabajo', estado: 'registrada' })]} />)
    expect(screen.queryByText(/\d días?/)).toBeNull()
  })
})
