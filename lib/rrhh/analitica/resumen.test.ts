import { describe, it, expect } from 'vitest'
import { armarAnalitica, type EntradaAnalitica } from './analitica'
import { COLUMNAS_PROHIBIDAS } from './columnas'
import { filasDeResumen } from './resumen'
import { PESTANAS } from './parametros'

const ENTRADA: EntradaAnalitica = {
  hoy: '2026-03-20', rango: { desde: '2026-03-01', hasta: '2026-03-31' }, comparar: true,
  personas: [{ id: 'A', empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: 'activo', start_date: '2025-01-01', end_date: null }],
  ausencias: [{ employee_id: 'A', fecha: '2026-03-03', tipo: 'incapacidad', departamentoId: 'd1' }],
  incapacidades: [], saldos: [{ employee_id: 'A', departamentoId: 'd1', disponible: 12, vencimiento: null }],
  contratos: [], evaluaciones: [], procesos: [], feriados: new Set(),
  fueraHoy: [{ colaborador: 'Ana, "la Jefa"', tipos: ['incapacidad'] }],
  nombresDepartamento: new Map([['d1', 'Operaciones']]), nombresEmpresa: new Map(), consolidado: false,
}
const D = armarAnalitica(ENTRADA)

describe('filasDeResumen', () => {
  it('cada pestaña produce filas con indicador, detalle, periodo y valor', () => {
    for (const p of PESTANAS) {
      const filas = filasDeResumen(D, p)
      expect(filas.length).toBeGreaterThan(0)
      for (const f of filas) expect(Object.keys(f).sort()).toEqual(['detalle', 'indicador', 'periodo', 'valor'])
    }
  })
  it('la plantilla trae el periodo actual y el anterior cuando se compara', () => {
    const filas = filasDeResumen(D, 'plantilla')
    const altas = filas.filter(f => f.indicador === 'Altas')
    expect(altas.map(f => f.periodo).sort()).toEqual(['2026-01-29 a 2026-02-28', '2026-03-01 a 2026-03-31'])
  })
  it('la plantilla informa las personas con fechas incompletas', () => {
    const fila = filasDeResumen(D, 'plantilla').find(f => f.indicador === 'Personas con fechas incompletas')
    expect(fila).toBeDefined()
    expect(fila?.valor).toBe(0)
  })
  it('sin comparar no hay filas del periodo anterior', () => {
    const d = armarAnalitica({ ...ENTRADA, comparar: false })
    expect(filasDeResumen(d, 'plantilla').filter(f => f.indicador === 'Altas')).toHaveLength(1)
  })
  it('una razón sin base sale vacía, no como 0 ni NaN', () => {
    const d = armarAnalitica({ ...ENTRADA, personas: [] })
    const r = filasDeResumen(d, 'plantilla').find(f => f.indicador === 'Rotación' && f.periodo.startsWith('2026-03'))
    expect(r?.valor).toBeNull()
  })
})

describe('filasDeResumen — contenido', () => {
  const texto = (p: (typeof PESTANAS)[number]) => JSON.stringify(filasDeResumen(D, p))
  it('ninguna pestaña emite salario, diagnóstico ni datos clínicos', () => {
    for (const p of PESTANAS) {
      const t = texto(p).toLowerCase()
      for (const prohibida of COLUMNAS_PROHIBIDAS) expect(t).not.toContain(prohibida)
    }
  })
  it('los valores numéricos no llevan NaN ni infinito', () => {
    for (const p of PESTANAS) expect(texto(p)).not.toMatch(/NaN|Infinity/)
  })
})
