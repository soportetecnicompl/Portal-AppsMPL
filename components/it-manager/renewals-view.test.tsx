// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'

import { RenewalsView } from './renewals-view'
import type { License } from '@/lib/it-manager/types'
import type { Empresa } from '@/lib/empresas/types'
import type { ConsumoPorEmpresa } from '@/lib/google/consumo'

/**
 * Cada tarjeta de renovación dice "N asignados". Para una licencia de Google esa cifra es la de
 * Google y la tarjeta lo dice; sin dato de Google cae al registro del portal y también lo dice. La
 * misma regla que el módulo de Licencias (`usoDeLicencia`): al decidir una renovación se mira
 * cuántos puestos se usan de verdad, no cuántos anotó alguien a mano.
 */

const EMPRESAS = [{ id: 'emp-1', nombre: 'MPL' }] as unknown as Empresa[]

const licencia = (extra: Partial<License> = {}) => ({
  id: 'l1', empresa_id: 'emp-1', name: 'Google Workspace', provider: 'Google', plan: 'Enterprise Plus',
  cost_per_unit: 12, billing_cycle: 'monthly' as const, total_units: 10, renewal_date: '2026-11',
  payment_method: '', notes: '', google_sku_id: 'SKU-1', created_at: '', updated_at: '',
  assigned_count: 3, daysUntil: 20, ...extra,
}) as License & { daysUntil: number }

const pintar = (l: ReturnType<typeof licencia>, consumo?: ConsumoPorEmpresa) =>
  render(<RenewalsView allLicenses={[l]} empresas={EMPRESAS} consumo={consumo} />)

describe('Renovaciones — asignados según la fuente', () => {
  it('con dato de Google muestra la cifra de Google y lo dice', () => {
    pintar(licencia({ assigned_count: 3 }), { 'emp-1': { 'SKU-1': 10 } })

    expect(screen.getByText(/10 asignados/)).toBeTruthy()
    expect(screen.getByText(/según Google/)).toBeTruthy()
    expect(screen.queryByText(/3 asignados/)).toBeNull()
  })

  it('sin dato de Google cae al registro del portal y lo dice', () => {
    pintar(licencia({ assigned_count: 3 }), {})

    expect(screen.getByText(/3 asignados/)).toBeTruthy()
    expect(screen.getByText(/portal.*sin dato de Google/)).toBeTruthy()
  })

  it('sin la prop consumo (Google no contestó) también cae al portal etiquetado', () => {
    pintar(licencia({ assigned_count: 3 }))

    expect(screen.getByText(/3 asignados/)).toBeTruthy()
    expect(screen.getByText(/portal.*sin dato de Google/)).toBeTruthy()
  })

  it('una licencia que no es de Google (sin SKU) queda como siempre, sin etiqueta', () => {
    pintar(licencia({ google_sku_id: null, assigned_count: 3 }), { 'emp-1': { 'SKU-1': 10 } })

    expect(screen.getByText(/3 asignados/)).toBeTruthy()
    expect(screen.queryByText(/Google\b.*asignados|según|sin dato/)).toBeNull()
  })

  it('el consumo es por empresa: el de otra empresa con el mismo SKU no cuenta', () => {
    pintar(licencia({ assigned_count: 3 }), { 'emp-2': { 'SKU-1': 10 } })

    expect(screen.getByText(/3 asignados/)).toBeTruthy()
    expect(screen.getByText(/sin dato de Google/)).toBeTruthy()
  })

  it('sin nadie asignado no pinta el renglón (como antes)', () => {
    pintar(licencia({ google_sku_id: null, assigned_count: 0 }))

    expect(screen.queryByText(/asignados/)).toBeNull()
  })
})
