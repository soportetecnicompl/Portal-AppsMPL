import { describe, it, expect } from 'vitest'
import { armarAnalitica, type EntradaAnalitica } from './analitica'
import type { PersonaAnalitica } from './tipos'

const p = (id: string, start: string, end: string | null = null, x: Partial<PersonaAnalitica> = {}): PersonaAnalitica => ({
  id, empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: 'activo',
  start_date: start, end_date: end, ...x,
})

const base = (extra: Partial<EntradaAnalitica> = {}): EntradaAnalitica => ({
  hoy: '2026-03-20',
  rango: { desde: '2026-03-01', hasta: '2026-03-31' },
  comparar: true,
  personas: [
    p('A', '2025-01-01'), p('B', '2025-01-01', '2026-03-10'), p('C', '2026-03-05'),
    p('D', '2026-03-31'), p('E', '2024-01-01', '2026-03-31'), p('F', '2026-04-01'),
  ],
  ausencias: [], incapacidades: [], saldos: [], contratos: [], evaluaciones: [], procesos: [],
  feriados: new Set(), fueraHoy: [],
  nombresDepartamento: new Map([['d1', 'Operaciones']]),
  nombresEmpresa: new Map([['e1', 'MPL']]),
  consolidado: false,
  ...extra,
})

describe('armarAnalitica — plantilla', () => {
  it('calcula inicial, final, altas, bajas y rotación del periodo', () => {
    const d = armarAnalitica(base())
    expect(d.plantilla.inicial).toBe(3)
    expect(d.plantilla.final).toBe(3)
    expect(d.plantilla.altas.actual).toBe(2)
    expect(d.plantilla.bajas.actual).toBe(2)
    expect(d.plantilla.rotacion.actual).toBeCloseTo(2 / 3)
  })
  it('compara con el periodo anterior de igual duración solo si se pide', () => {
    expect(armarAnalitica(base()).anterior).toEqual({ desde: '2026-01-29', hasta: '2026-02-28' })
    const sin = armarAnalitica(base({ comparar: false }))
    expect(sin.anterior).toBeNull()
    expect(sin.plantilla.altas.anterior).toBeNull()
  })
  it('el desglose por empresa existe solo en el consolidado', () => {
    expect(armarAnalitica(base()).plantilla.porEmpresa).toBeNull()
    const c = armarAnalitica(base({ consolidado: true }))
    expect(c.plantilla.porEmpresa).toEqual([{ clave: 'e1', etiqueta: 'MPL', valor: 3 }])
  })
  it('etiqueta los departamentos y marca "Sin departamento" cuando falta', () => {
    const d = armarAnalitica(base({ personas: [p('A', '2025-01-01'), p('B', '2025-01-01', null, { departamento_id: null })] }))
    expect(d.plantilla.porDepartamento.map(x => x.etiqueta).sort()).toEqual(['Operaciones', 'Sin departamento'])
  })
  it('cuenta los inactivos sin fecha de baja y no los pone en la plantilla', () => {
    const d = armarAnalitica(base({ personas: [p('A', '2020-01-01', null, { estado_laboral: 'inactivo' })] }))
    expect(d.plantilla.datosIncompletos).toBe(1)
    expect(d.plantilla.final).toBe(0)
  })
})

describe('armarAnalitica — sin base de cálculo', () => {
  it('sin personas la rotación y la tasa son null, y nada es NaN ni infinito', () => {
    const d = armarAnalitica(base({ personas: [] }))
    expect(d.plantilla.rotacion.actual).toBeNull()
    expect(d.ausentismo.tasa.actual).toBeNull()
    const json = JSON.stringify(d)
    expect(json).not.toMatch(/NaN|Infinity/)
  })
})

describe('armarAnalitica — ausentismo', () => {
  it('suma días y tasa del periodo y del anterior con los feriados descontados', () => {
    const d = armarAnalitica(base({
      ausencias: [
        { employee_id: 'A', fecha: '2026-03-03', tipo: 'incapacidad', departamentoId: 'd1' },
        { employee_id: 'A', fecha: '2026-02-10', tipo: 'incapacidad', departamentoId: 'd1' }, // periodo anterior
        { employee_id: 'A', fecha: '2026-03-04', tipo: 'vacaciones', departamentoId: 'd1' },  // no cuenta
      ],
    }))
    expect(d.ausentismo.diasAusencia.actual).toBe(1)
    expect(d.ausentismo.diasAusencia.anterior).toBe(1)
    expect(d.ausentismo.diasHabiles).toBe(22) // marzo 2026 tiene 22 días hábiles sin feriados
    expect(d.ausentismo.tasa.actual).toBeCloseTo(1 / (3 * 22))
  })
})

describe('armarAnalitica — vacaciones, contratos y desempeño', () => {
  it('calcula saldos, vencimientos y umbral', () => {
    const d = armarAnalitica(base({
      saldos: [
        { employee_id: 'A', departamentoId: 'd1', disponible: 31, vencimiento: { numero: 1, dias: 5, fecha: '2026-04-01' } },
        { employee_id: 'C', departamentoId: 'd1', disponible: 10, vencimiento: null },
      ],
    }))
    expect(d.vacaciones.total).toBe(41)
    expect(d.vacaciones.sobreUmbral).toBe(1)
    expect(d.vacaciones.porVencer).toBe(1)
  })
  it('lleva contratos, evaluaciones y procesos', () => {
    const d = armarAnalitica(base({
      contratos: [{ employee_id: 'A', tipo: 'temporal', fecha_fin: '2026-03-25', vigente: true }],
      procesos: [{ employee_id: 'C', tipo: 'onboarding', estado: 'abierto' }],
    }))
    expect(d.contratos.d30).toBe(1)
    expect(d.contratos.procesos).toEqual({ onboarding: 1, offboarding: 0 })
  })
})

describe('armarAnalitica — nada de compensación', () => {
  it('ninguna clave del resultado habla de salario, diagnóstico ni datos clínicos', () => {
    const json = JSON.stringify(armarAnalitica(base()))
    for (const prohibida of ['salario', 'moneda', 'diagnostico', 'medico', 'centro_medico']) {
      expect(json.toLowerCase()).not.toContain(prohibida)
    }
  })
})
