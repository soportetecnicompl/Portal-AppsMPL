// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PortalCard } from './portal-card'
import type { Portal } from '@/lib/portales'

const base: Portal = {
  id: 'rrhh', nombre: 'Recursos Humanos', descripcion: 'Expediente del personal',
  url: '/portales/rrhh', icon: 'Users', categoria: 'Administración',
}

describe('PortalCard', () => {
  it('un módulo disponible es un enlace a su ruta, con categoría y acción', () => {
    render(<PortalCard portal={base} />)
    const enlace = screen.getByRole('link')
    expect(enlace).toHaveAttribute('href', '/portales/rrhh')
    expect(screen.getByText('Recursos Humanos')).toBeInTheDocument()
    expect(screen.getByText('Administración')).toBeInTheDocument()
    expect(screen.getByText('Abrir')).toBeInTheDocument()
  })

  it('un módulo sin construir no es un enlace y dice "Próximamente"', () => {
    render(<PortalCard portal={{ ...base, id: 'nomina', nombre: 'Nómina', url: '#' }} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Próximamente')).toBeInTheDocument()
    expect(screen.queryByText('Abrir')).toBeNull()
  })

  it('sin novedades el círculo del ícono no lleva punto', () => {
    render(<PortalCard portal={base} />)
    expect(screen.queryByText(/novedad/)).toBeNull()
    render(<PortalCard portal={base} novedades={0} />)
    expect(screen.queryByText(/novedad/)).toBeNull()
  })

  it('con novedades lleva el punto y avisa cuántas', () => {
    render(<PortalCard portal={base} novedades={4} />)
    expect(screen.getByText('4 novedades')).toBeInTheDocument()
  })

  it('un módulo sin construir no lleva punto aunque se le pasen novedades', () => {
    render(<PortalCard portal={{ ...base, url: '#' }} novedades={4} />)
    expect(screen.queryByText(/novedad/)).toBeNull()
  })

  it('un módulo deshabilitado no es un enlace, dice "Deshabilitado" y no lleva punto de novedad', () => {
    render(<PortalCard portal={base} deshabilitado novedades={5} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Deshabilitado')).toBeInTheDocument()
    expect(screen.queryByText('Abrir')).toBeNull()
    expect(screen.queryByText(/novedad/)).toBeNull()
  })
})
