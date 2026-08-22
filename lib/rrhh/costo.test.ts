import { describe, it, expect } from 'vitest'
import { ANIOS_AMORTIZACION, costoAnual } from './costo'

/**
 * El costo total por colaborador es lo que Marcelo pidió en el demo de Legadmi: "para tener el
 * costo total de un empleado, si tiene todo, lo puedo ver en la planilla con gastos y con
 * nómina". Hoy no existe en ningún sistema de MPL: IT tiene el costo de equipos y licencias,
 * RRHH tiene el salario, y nadie los suma.
 */
describe('costoAnual', () => {
  const EQUIPO = [{ purchase_price: 48000 }]              // amortizado en ANIOS_AMORTIZACION
  const LICENCIAS = [
    { cost_per_unit: 100, billing_cycle: 'monthly' },     // 1200 al año
    { cost_per_unit: 500, billing_cycle: 'annual' },      // 500 al año
  ]

  it('suma salario anual, licencias anuales y equipo amortizado', () => {
    const r = costoAnual({ salarioMensual: 25000, equipos: EQUIPO, licencias: LICENCIAS })
    expect(r.salarioAnual).toBe(300000)                    // 25000 x 12
    expect(r.licenciasAnual).toBe(1700)                    // 1200 + 500
    expect(r.equipoAnual).toBe(48000 / ANIOS_AMORTIZACION)
    expect(r.total).toBe(300000 + 1700 + 48000 / ANIOS_AMORTIZACION)
  })

  /**
   * Sin el permiso de compensación no llega el salario, y el costo NO puede quedar en cero: el
   * equipo y las licencias no son compensación y se ven igual. Lo que cambia es que el total
   * queda marcado como parcial, para que nadie lo lea como el costo completo.
   */
  it('sin salario devuelve el costo de IT y se marca como parcial', () => {
    const r = costoAnual({ salarioMensual: null, equipos: EQUIPO, licencias: LICENCIAS })
    expect(r.salarioAnual).toBeNull()
    expect(r.licenciasAnual).toBe(1700)
    expect(r.parcial).toBe(true)
    expect(r.total).toBe(1700 + 48000 / ANIOS_AMORTIZACION)
  })

  it('con salario no es parcial', () => {
    expect(costoAnual({ salarioMensual: 1, equipos: [], licencias: [] }).parcial).toBe(false)
  })

  it('un colaborador sin equipos ni licencias cuesta su salario', () => {
    const r = costoAnual({ salarioMensual: 20000, equipos: [], licencias: [] })
    expect(r.total).toBe(240000)
    expect(r.equipoAnual).toBe(0)
  })

  it('ignora precios de compra nulos o ausentes', () => {
    const r = costoAnual({
      salarioMensual: 0,
      equipos: [{ purchase_price: null }, { purchase_price: 4800 }],
      licencias: [],
    })
    expect(r.equipoAnual).toBe(4800 / ANIOS_AMORTIZACION)
  })

  it('un ciclo de facturación desconocido se cuenta como anual, no se descarta', () => {
    // Descartarlo subestimaría el costo en silencio, que es peor que sobreestimarlo.
    const r = costoAnual({
      salarioMensual: null,
      equipos: [],
      licencias: [{ cost_per_unit: 900, billing_cycle: 'trimestral' }],
    })
    expect(r.licenciasAnual).toBe(900)
  })

  it('no inventa un costo cuando no hay nada', () => {
    const r = costoAnual({ salarioMensual: null, equipos: [], licencias: [] })
    expect(r.total).toBe(0)
    expect(r.parcial).toBe(true)
  })
})
