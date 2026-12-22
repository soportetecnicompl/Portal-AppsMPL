// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { DashboardView } from './dashboard-view'
import type { DashboardStats, License } from '@/lib/it-manager/types'
import type { Empresa } from '@/lib/empresas/types'

const empresa = { id: 'e1', nombre: 'MPL Seguros' } as Empresa
const licencia = (id: string, name: string, daysUntil: number): DashboardStats['upcomingRenewals'][number] => ({
  id, name, provider: 'Proveedor', plan: 'Business', empresa_id: 'e1', cost_per_unit: 100,
  billing_cycle: 'annual', total_units: 2, renewal_date: '2026-12-23', daysUntil, assigned_count: 0,
} as unknown as License & { assigned_count: number; daysUntil: number })

const stats = (renovaciones: DashboardStats['upcomingRenewals'] = []): DashboardStats => ({
  activeEmployees: 48, inactiveEmployees: 3, availableAssets: 12, assignedAssets: 61,
  totalLicenses: 27, monthlyLicenses: 9, annualLicenseCost: 184500,
  upcomingRenewals: renovaciones, recentActivity: [],
})

describe('DashboardView con el estilo de la plataforma', () => {
  it('los cuatro indicadores llevan su cifra y su nota', () => {
    render(<DashboardView stats={stats()} empresas={[empresa]} />)
    expect(screen.getByText('Usuarios activos')).toBeInTheDocument()
    expect(screen.getByText('48')).toBeInTheDocument()
    expect(screen.getByText('3 inactivos')).toBeInTheDocument()
    expect(screen.getByText('61 asignados')).toBeInTheDocument()
    expect(screen.getByText('9 mensuales')).toBeInTheDocument()
  })

  it('las renovaciones son una tabla con encabezados, y la urgencia sale de los días que quedan', () => {
    render(<DashboardView
      stats={stats([licencia('a', 'Microsoft 365', 12), licencia('b', 'Google Workspace', 41), licencia('c', 'Adobe', 74)])}
      empresas={[empresa]}
    />)
    const tabla = screen.getByRole('table')
    for (const col of ['Licencia', 'Vence', 'Quedan', 'Costo/año']) {
      expect(within(tabla).getByRole('columnheader', { name: col })).toBeInTheDocument()
    }
    expect(within(tabla).getAllByRole('row')).toHaveLength(4) // encabezado + 3
    expect(screen.getByText('12 días')).toHaveClass('bg-warning-10') // ≤30 días: próxima
    expect(screen.getByText('41 días')).toHaveClass('bg-success-10')
  })

  it('una renovación que vence en menos de una semana se marca como urgente', () => {
    render(<DashboardView stats={stats([licencia('a', 'Microsoft 365', 5)])} empresas={[empresa]} />)
    expect(screen.getByText('5 días')).toHaveClass('bg-error-10')
  })

  it('sin renovaciones no hay tabla', () => {
    render(<DashboardView stats={stats()} empresas={[empresa]} />)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('Sin vencimientos próximos')).toBeInTheDocument()
  })

  it('enlaza a Renovaciones y al Historial', () => {
    render(<DashboardView stats={stats()} empresas={[empresa]} />)
    expect(screen.getByRole('link', { name: /Ver todas/ })).toHaveAttribute('href', '/portales/it-manager/renewals')
    expect(screen.getByRole('link', { name: /Historial/ })).toHaveAttribute('href', '/portales/it-manager/actividad')
  })
})
