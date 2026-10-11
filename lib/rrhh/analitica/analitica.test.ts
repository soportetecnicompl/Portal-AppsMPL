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

// Recorre todo el resultado y exige que cada número sea finito. `JSON.stringify` convierte NaN e
// Infinity en null, así que revisar el JSON no detecta nada: hay que mirar los números reales.
function numerosNoFinitos(valor: unknown, ruta = 'resultado'): string[] {
  if (typeof valor === 'number') return Number.isFinite(valor) ? [] : [`${ruta}=${valor}`]
  if (Array.isArray(valor)) return valor.flatMap((v, i) => numerosNoFinitos(v, `${ruta}[${i}]`))
  if (valor && typeof valor === 'object') {
    return Object.entries(valor).flatMap(([k, v]) => numerosNoFinitos(v, `${ruta}.${k}`))
  }
  return []
}

// Fixture con valores DISTINTOS en cada periodo (actual: 2026-03-01..03-31; anterior: 2026-01-29..02-28).
const conDatos = () => base({
  personas: [
    p('A', '2025-01-01'),                  // en plantilla todo el tiempo
    p('B', '2025-01-01', '2026-02-10'),    // baja en el periodo anterior
    p('C', '2026-02-05', '2026-03-15'),    // alta en el anterior, baja en el actual
    p('G', '2024-01-01', '2026-03-25'),    // baja en el actual
    p('D', '2026-03-10'),                  // alta en el actual
    p('E', '2026-03-20'),                  // alta en el actual
    p('F', '2026-03-01'),                  // alta en el actual (el primer día)
  ],
  ausencias: [
    // Periodo anterior: 3 días (A el 10 cuenta UNA vez aunque tenga dos tipos; vacaciones no cuentan).
    { employee_id: 'A', fecha: '2026-02-10', tipo: 'incapacidad', departamentoId: 'd1' },
    { employee_id: 'A', fecha: '2026-02-10', tipo: 'permiso_sin_sueldo', departamentoId: 'd1' },
    { employee_id: 'A', fecha: '2026-02-11', tipo: 'permiso_con_sueldo', departamentoId: 'd1' },
    { employee_id: 'B', fecha: '2026-02-02', tipo: 'falta_injustificada', departamentoId: 'd1' },
    { employee_id: 'A', fecha: '2026-02-12', tipo: 'vacaciones', departamentoId: 'd1' },
    // Periodo actual: 2 días.
    { employee_id: 'A', fecha: '2026-03-03', tipo: 'incapacidad', departamentoId: 'd1' },
    { employee_id: 'F', fecha: '2026-03-04', tipo: 'permiso_con_sueldo', departamentoId: 'd1' },
    { employee_id: 'F', fecha: '2026-03-05', tipo: 'home_office', departamentoId: 'd1' },
  ],
  saldos: [
    { employee_id: 'A', departamentoId: 'd1', disponible: 31, vencimiento: { numero: 1, dias: 5, fecha: '2026-04-01' } },
    { employee_id: 'C', departamentoId: 'd1', disponible: 10, vencimiento: { numero: 1, dias: 2, fecha: '2026-06-18' } }, // 90 días: dentro
    { employee_id: 'D', departamentoId: 'd1', disponible: 4, vencimiento: { numero: 1, dias: 1, fecha: '2026-06-19' } },  // 91 días: fuera
    { employee_id: 'E', departamentoId: 'd1', disponible: 3, vencimiento: null },
  ],
})

describe('armarAnalitica — el periodo anterior usa su propio rango', () => {
  it('altas, bajas, promedio y rotación difieren entre periodo y anterior', () => {
    const d = armarAnalitica(conDatos())
    // Actual: inicial (28-feb) = A,C,G = 3; final (31-mar) = A,D,E,F = 4; promedio 3.5.
    //   altas D,E,F = 3; bajas C,G = 2; rotación 2 / 3.5.
    expect(d.plantilla.altas.actual).toBe(3)
    expect(d.plantilla.bajas.actual).toBe(2)
    expect(d.plantilla.promedio.actual).toBeCloseTo(3.5)
    expect(d.plantilla.rotacion.actual).toBeCloseTo(2 / 3.5)
    // Anterior: inicial (28-ene) = A,B,G = 3; final (28-feb) = A,C,G = 3; promedio 3.
    //   altas C = 1; bajas B = 1; rotación 1 / 3.
    expect(d.plantilla.altas.anterior).toBe(1)
    expect(d.plantilla.bajas.anterior).toBe(1)
    expect(d.plantilla.promedio.anterior).toBeCloseTo(3)
    expect(d.plantilla.rotacion.anterior).toBeCloseTo(1 / 3)
  })
  it('días de ausencia y tasa difieren entre periodo y anterior', () => {
    const d = armarAnalitica(conDatos())
    // Días hábiles: marzo 2026 = 22; 2026-01-29..02-28 = jue 29 + vie 30 (2) + 20 de febrero = 22.
    // Actual: 2 días / (3.5 × 22). Anterior: 3 días / (3 × 22).
    expect(d.ausentismo.diasHabiles).toBe(22)
    expect(d.ausentismo.diasAusencia.actual).toBe(2)
    expect(d.ausentismo.diasAusencia.anterior).toBe(3)
    expect(d.ausentismo.tasa.actual).toBeCloseTo(2 / (3.5 * 22))
    expect(d.ausentismo.tasa.anterior).toBeCloseTo(3 / (3 * 22))
  })
})

describe('armarAnalitica — invariantes', () => {
  it('la plantilla cierra: final = inicial + altas − bajas', () => {
    const d = armarAnalitica(conDatos())
    expect(d.plantilla.final).toBe(d.plantilla.inicial + d.plantilla.altas.actual! - d.plantilla.bajas.actual!)
  })
  it('la lista de por vencer tiene tantas filas como el contador (dentro y fuera de 90 días)', () => {
    const d = armarAnalitica(conDatos())
    expect(d.vacaciones.porVencer).toBe(2)
    expect(d.vacaciones.listaPorVencer).toHaveLength(d.vacaciones.porVencer)
    expect(d.vacaciones.listaPorVencer.map(x => x.employee_id)).toEqual(['A', 'C'])
  })
  it('ningún número del resultado es NaN ni infinito', () => {
    expect(numerosNoFinitos(armarAnalitica(conDatos()))).toEqual([])
    expect(numerosNoFinitos(armarAnalitica(base({ personas: [] })))).toEqual([])
  })
})

describe('armarAnalitica — sin personas', () => {
  it('rotación y tasa son null en el periodo y en el anterior, y la plantilla es 0', () => {
    const d = armarAnalitica(base({ personas: [] }))
    expect(d.plantilla.inicial).toBe(0)
    expect(d.plantilla.final).toBe(0)
    expect(d.plantilla.rotacion.actual).toBeNull()
    expect(d.plantilla.rotacion.anterior).toBeNull()
    expect(d.ausentismo.tasa.actual).toBeNull()
    expect(d.ausentismo.tasa.anterior).toBeNull()
  })
})
