import { describe, it, expect } from 'vitest'
import { getSlaInfo, slaComplianceStats, SLA_HOURS } from './sla'
import type { Ticket } from './types'

const HORA = 3_600_000

function ticket(p: Partial<Ticket>): Ticket {
  return {
    id: 'id', number: 1, title: 't', description: '', type: 'soporte',
    status: 'abierto', priority: 'media', employee_id: null, asset_id: null,
    license_id: null, assigned_to: '', created_by: '', created_by_email: '',
    notes: '', resolved_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...p,
  }
}

describe('getSlaInfo', () => {
  it('un ticket crítico recién creado está en ok', () => {
    const info = getSlaInfo(ticket({ priority: 'critica' }))
    expect(info.status).toBe('ok')
    expect(info.remainingMs).toBeGreaterThan(0)
  })

  it('marca breached cuando pasó el plazo', () => {
    const creado = new Date(Date.now() - (SLA_HOURS.critica + 1) * HORA).toISOString()
    expect(getSlaInfo(ticket({ priority: 'critica', created_at: creado })).status).toBe('breached')
  })

  it('marca warning bajo el 25% del plazo restante', () => {
    // media = 24h; a 23h de creado queda 1h ≈ 4% del plazo
    const creado = new Date(Date.now() - 23 * HORA).toISOString()
    expect(getSlaInfo(ticket({ priority: 'media', created_at: creado })).status).toBe('warning')
  })

  it('un resuelto dentro del plazo es ok y resolvedOnTime', () => {
    const creado = new Date(Date.now() - 3 * HORA).toISOString()
    const resuelto = new Date(Date.now() - 2 * HORA).toISOString()
    const info = getSlaInfo(ticket({ status: 'resuelto', created_at: creado, resolved_at: resuelto }))
    expect(info.resolvedOnTime).toBe(true)
    expect(info.status).toBe('ok')
  })

  it('un resuelto fuera del plazo es breached', () => {
    const creado = new Date(Date.now() - 50 * HORA).toISOString()
    const resuelto = new Date(Date.now() - 1 * HORA).toISOString()
    const info = getSlaInfo(ticket({ status: 'resuelto', priority: 'media', created_at: creado, resolved_at: resuelto }))
    expect(info.resolvedOnTime).toBe(false)
    expect(info.status).toBe('breached')
  })
})

describe('slaComplianceStats', () => {
  it('no devuelve NaN cuando un resuelto no tiene resolved_at', () => {
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', resolved_at: null }),
    ])
    expect(stats.avgResolutionLabel).toBeNull()
    expect(stats.compliancePct).toBeNull()
    expect(stats.resueltosSinFecha).toBe(1)
  })

  it('calcula el promedio solo con los resueltos que tienen fecha', () => {
    const creado = new Date(Date.now() - 4 * HORA).toISOString()
    const resuelto = new Date(Date.now() - 2 * HORA).toISOString()
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', created_at: creado, resolved_at: resuelto }),
      ticket({ id: 'b', status: 'resuelto', resolved_at: null }),
    ])
    expect(stats.avgResolutionLabel).toBe('2.0h')
    expect(stats.resueltosSinFecha).toBe(1)
  })

  it('cuenta activos por estado de SLA', () => {
    const viejo = new Date(Date.now() - 100 * HORA).toISOString()
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'abierto' }),
      ticket({ id: 'b', status: 'abierto', priority: 'critica', created_at: viejo }),
      ticket({ id: 'c', status: 'cancelado' }),
    ])
    expect(stats.ok).toBe(1)
    expect(stats.breached).toBe(1)
  })

  it('con lista vacía devuelve ceros y nulls, sin NaN', () => {
    const stats = slaComplianceStats([])
    expect(stats.ok).toBe(0)
    expect(stats.compliancePct).toBeNull()
    expect(stats.avgResolutionLabel).toBeNull()
  })

  it('el cumplimiento es un porcentaje entero', () => {
    const creado = new Date(Date.now() - 2 * HORA).toISOString()
    const aTiempo = new Date(Date.now() - 1 * HORA).toISOString()
    const tarde = new Date(Date.now()).toISOString()
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', priority: 'critica', created_at: creado, resolved_at: aTiempo }),
      ticket({ id: 'b', status: 'resuelto', priority: 'critica', created_at: new Date(Date.now() - 10 * HORA).toISOString(), resolved_at: tarde }),
    ])
    expect(stats.compliancePct).toBe(50)
  })
})
