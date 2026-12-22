// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TableroView } from './tablero-view'
import type { Saldo } from '@/lib/rrhh/saldo'

const base = {
  pendientes: [], ausentes: [], salidas: [], ventanaDias: 14, semanas: [], mes: '2026-12', hoy: '2026-12-11',
}
const saldo = { disponible: 12 } as unknown as Saldo

describe('TableroView: la tarjeta de vacaciones', () => {
  it('muestra los días disponibles en grande y el acceso a solicitar', () => {
    render(<TableroView {...base} saldo={saldo} vencimiento={null} />)
    const tarjeta = screen.getByRole('region', { name: 'Días de vacaciones disponibles' })
    expect(tarjeta).toHaveTextContent('12')
    expect(screen.getByRole('link', { name: 'Solicitar vacaciones' })).toHaveAttribute('href', '/portales/rrhh/vacaciones')
  })

  it('lleva el vencimiento dentro de la tarjeta', () => {
    render(<TableroView {...base} saldo={saldo} vencimiento={{ numero: 1, dias: 4, fecha: '31/01/2027' }} />)
    expect(screen.getByRole('region', { name: 'Días de vacaciones disponibles' })).toHaveTextContent('4 días')
    expect(screen.getByText('31/01/2027')).toBeInTheDocument()
  })

  it('si el saldo no se pudo calcular lo dice y no inventa un número', () => {
    render(<TableroView {...base} saldo={null} vencimiento={null} />)
    const tarjeta = screen.getByRole('region', { name: 'Días de vacaciones disponibles' })
    expect(tarjeta).toHaveTextContent('—')
    expect(tarjeta).toHaveTextContent('No se pudo calcular tu saldo')
  })

  it('pendientes y fuera hoy siguen como números aparte', () => {
    render(<TableroView {...base} saldo={saldo} vencimiento={null} />)
    expect(screen.getByText('Pendientes de respuesta')).toBeInTheDocument()
    expect(screen.getAllByText('Fuera hoy').length).toBeGreaterThan(0)
  })
})
