import { describe, it, expect } from 'vitest'
import { armarAnalitica, type EntradaAnalitica } from './analitica'
import { COLUMNAS_PROHIBIDAS } from './columnas'
import { csvDeAnalitica, filasDeCsv, nombreDeArchivo } from './csv'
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

describe('filasDeCsv', () => {
  it('cada pestaña produce filas con indicador, detalle, periodo y valor', () => {
    for (const p of PESTANAS) {
      const filas = filasDeCsv(D, p)
      expect(filas.length).toBeGreaterThan(0)
      for (const f of filas) expect(Object.keys(f).sort()).toEqual(['detalle', 'indicador', 'periodo', 'valor'])
    }
  })
  it('la plantilla trae el periodo actual y el anterior cuando se compara', () => {
    const filas = filasDeCsv(D, 'plantilla')
    const altas = filas.filter(f => f.indicador === 'Altas')
    expect(altas.map(f => f.periodo).sort()).toEqual(['2026-01-29 a 2026-02-28', '2026-03-01 a 2026-03-31'])
  })
  it('la plantilla informa las personas con fechas incompletas', () => {
    const fila = filasDeCsv(D, 'plantilla').find(f => f.indicador === 'Personas con fechas incompletas')
    expect(fila).toBeDefined()
    expect(fila?.valor).toBe(0)
  })
  it('sin comparar no hay filas del periodo anterior', () => {
    const d = armarAnalitica({ ...ENTRADA, comparar: false })
    expect(filasDeCsv(d, 'plantilla').filter(f => f.indicador === 'Altas')).toHaveLength(1)
  })
  it('una razón sin base sale vacía, no como 0 ni NaN', () => {
    const d = armarAnalitica({ ...ENTRADA, personas: [] })
    const r = filasDeCsv(d, 'plantilla').find(f => f.indicador === 'Rotación' && f.periodo.startsWith('2026-03'))
    expect(r?.valor).toBeNull()
  })
})

describe('csvDeAnalitica', () => {
  it('escapa comas y comillas del texto', () => {
    const csv = csvDeAnalitica(D, 'ausentismo')
    expect(csv).toContain('"Ana, ""la Jefa"""')
  })
  it('la primera línea son los encabezados y se separa con CRLF', () => {
    const csv = csvDeAnalitica(D, 'plantilla')
    expect(csv.split('\r\n')[0]).toBe('Indicador,Detalle,Periodo,Valor')
  })
  it('ninguna pestaña emite salario, diagnóstico ni datos clínicos', () => {
    for (const p of PESTANAS) {
      const csv = csvDeAnalitica(D, p).toLowerCase()
      for (const prohibida of COLUMNAS_PROHIBIDAS) expect(csv).not.toContain(prohibida)
    }
  })
  it('los valores numéricos no llevan NaN ni infinito', () => {
    for (const p of PESTANAS) expect(csvDeAnalitica(D, p)).not.toMatch(/NaN|Infinity/)
  })
})

describe('nombreDeArchivo', () => {
  it('lleva la pestaña y el rango', () => {
    expect(nombreDeArchivo(D, 'ausentismo')).toBe('analitica-ausentismo-2026-03-01-a-2026-03-31.csv')
  })
})
