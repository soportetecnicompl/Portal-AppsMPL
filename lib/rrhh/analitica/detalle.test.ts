import { describe, it, expect } from 'vitest'
import { armarDetalle, type EntradaDetalle, type FichaPersona } from './detalle'
import type { PersonaAnalitica } from './tipos'

const ficha = (id: string, nombre: string, extra: Partial<FichaPersona> = {}): FichaPersona => ({
  id, nombre, departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', empresa: 'MPL',
  tipoContrato: 'permanente', estadoLaboral: 'activo', inicio: '2025-01-01', fin: null, ...extra,
})
const persona = (id: string, start: string | null, end: string | null = null, estado = 'activo'): PersonaAnalitica => ({
  id, empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: estado, start_date: start, end_date: end,
})

const FICHAS = new Map<string, FichaPersona>([
  ['A', ficha('A', 'Ana Pérez', { inicio: '2025-01-01' })],
  ['B', ficha('B', 'Beto Ruiz', { inicio: '2025-01-01', fin: '2026-03-10', estadoLaboral: 'inactivo' })],
  ['C', ficha('C', 'Carla Soto', { inicio: '2026-03-05' })],
  ['D', ficha('D', 'Dani Vega', { inicio: null, estadoLaboral: 'activo' })],   // sin ingreso: incompleto
  ['E', ficha('E', 'Eli Mora', { inicio: '2020-01-01', estadoLaboral: 'inactivo' })], // inactivo sin baja
])
const base = (extra: Partial<EntradaDetalle> = {}): EntradaDetalle => ({
  hoy: '2026-03-20',
  rango: { desde: '2026-03-01', hasta: '2026-03-31' },
  alcanceTipo: 'todos', miEmployeeId: null,
  personas: [
    persona('A', '2025-01-01'), persona('B', '2025-01-01', '2026-03-10', 'inactivo'),
    persona('C', '2026-03-05'), persona('D', null), persona('E', '2020-01-01', null, 'inactivo'),
  ],
  fichas: FICHAS, ausencias: [], incapacidades: [], saldos: [], contratos: [], evaluaciones: [],
  procesos: [], fueraHoy: [],
  ...extra,
})

describe('plantilla, altas, bajas e incompletos', () => {
  it('la plantilla al cierre son A y C, ordenadas por nombre, con ingreso y antigüedad', () => {
    const f = armarDetalle(base()).plantilla
    expect(f.map(x => x.id)).toEqual(['A', 'C'])
    expect(f[0]).toMatchObject({ nombre: 'Ana Pérez', departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', ingreso: '2025-01-01' })
    expect(f[0]!.antiguedadMeses).toBe(14) // 2025-01-01 → 2026-03-31
    expect(f[1]!.antiguedadMeses).toBe(0)
  })
  it('las altas del periodo son las de start_date dentro del rango, con el ingreso', () => {
    const f = armarDetalle(base()).altas
    expect(f.map(x => x.id)).toEqual(['C'])
    expect(f[0]).toMatchObject({ ingreso: '2026-03-05', tipoContrato: 'permanente' })
  })
  it('las bajas del periodo son las de end_date dentro del rango, con fecha y antigüedad al salir', () => {
    const f = armarDetalle(base()).bajas
    expect(f.map(x => x.id)).toEqual(['B'])
    expect(f[0]).toMatchObject({ baja: '2026-03-10', ingreso: '2025-01-01' })
    expect(f[0]!.antiguedadMeses).toBe(14) // 2025-01-01 → 2026-03-10 = 1 año y 2 meses
  })
  it('los incompletos dicen QUÉ falta', () => {
    const f = armarDetalle(base()).incompletos
    expect(f.map(x => [x.id, x.falta])).toEqual([
      ['D', 'Sin fecha de ingreso'],
      ['E', 'Inactivo sin fecha de baja'],
    ])
  })
  it('una baja anterior al ingreso se explica', () => {
    const e = base({ personas: [persona('F', '2026-03-10', '2026-03-01')], fichas: new Map([['F', ficha('F', 'Fer Gil', { inicio: '2026-03-10', fin: '2026-03-01' })]]) })
    expect(armarDetalle(e).incompletos[0]!.falta).toBe('Baja anterior al ingreso')
  })
  it('una persona sin ficha no desaparece: sale con "(sin nombre)"', () => {
    const e = base({ personas: [persona('Z', '2026-03-05')], fichas: new Map() })
    expect(armarDetalle(e).altas[0]!.nombre).toBe('(sin nombre)')
  })
})

describe('ausencias e incapacidades', () => {
  const aus = (id: string, fecha: string, tipo: string) => ({ employee_id: id, fecha, tipo, departamentoId: 'd1' })
  it('lista cada día del periodo con el tipo y si cuenta como ausentismo', () => {
    const f = armarDetalle(base({ ausencias: [
      aus('A', '2026-03-03', 'incapacidad'), aus('A', '2026-03-04', 'vacaciones'),
      aus('C', '2026-02-10', 'incapacidad'), // fuera del periodo
    ] })).ausencias
    expect(f.map(x => [x.id, x.fecha, x.tipo, x.cuenta])).toEqual([
      ['A', '2026-03-03', 'incapacidad', true],
      ['A', '2026-03-04', 'vacaciones', false],
    ])
  })
  it('con alcance distinto de todos, los tipos sensibles ajenos salen velados pero cuenta se calcula antes', () => {
    const f = armarDetalle(base({ alcanceTipo: 'equipo', miEmployeeId: 'C', ausencias: [aus('A', '2026-03-03', 'incapacidad')] })).ausencias
    expect(f[0]!.tipo).not.toBe('incapacidad')
    expect(f[0]!.cuenta).toBe(true)
  })
  it('las incapacidades registradas que tocan el periodo traen los días dentro de él', () => {
    const inc = (estado: string) => ({ employee_id: 'A', tipo: 'enfermedad', desde: '2026-02-25', hasta: '2026-03-05', estado })
    const f = armarDetalle(base({ incapacidades: [inc('registrada'), inc('reportada')] })).incapacidades
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ id: 'A', tipo: 'enfermedad', desde: '2026-02-25', hasta: '2026-03-05', dias: 5 })
  })
  it('sin alcance todos no hay lista de incapacidades', () => {
    const e = base({ alcanceTipo: 'equipo', miEmployeeId: 'A', incapacidades: [{ employee_id: 'A', tipo: 'enfermedad', desde: '2026-03-01', hasta: '2026-03-02', estado: 'registrada' }] })
    expect(armarDetalle(e).incapacidades).toEqual([])
  })
  it('fuera hoy trae el nombre y los tipos tal como llegan (ya velados por el servidor)', () => {
    const f = armarDetalle(base({ fueraHoy: [{ employeeId: 'A', tipos: ['permiso_con_sueldo'] }] })).fueraHoy
    expect(f).toEqual([{ id: 'A', nombre: 'Ana Pérez', departamento: 'Operaciones', tipos: ['permiso_con_sueldo'] }])
  })
})

describe('saldos, contratos, evaluaciones y procesos', () => {
  it('saldos: marca más de 30 días y por vencer, ordenados de mayor a menor saldo', () => {
    const f = armarDetalle(base({ saldos: [
      { employee_id: 'A', departamentoId: 'd1', disponible: 31, vencimiento: { numero: 1, dias: 5, fecha: '2026-04-01' } },
      { employee_id: 'C', departamentoId: 'd1', disponible: 30, vencimiento: null },
    ] })).saldos
    expect(f.map(x => x.id)).toEqual(['A', 'C'])
    expect(f[0]).toMatchObject({ saldo: 31, masDe30: true, porVencer: true, venceFecha: '2026-04-01', venceDias: 12 })
    expect(f[1]).toMatchObject({ saldo: 30, masDe30: false, porVencer: false, venceFecha: null, venceDias: null })
  })
  it('contratos: vigentes que vencen en 90 días o ya vencidos, con cubeta, de más urgente a menos', () => {
    const c = (id: string, fin: string | null, vigente = true) => ({ employee_id: id, tipo: 'temporal', fecha_fin: fin, vigente })
    const f = armarDetalle(base({ contratos: [
      c('A', '2026-06-10'),            // +82 días → 61-90
      c('C', '2026-03-18'),            // vencido (−2)
      c('B', '2026-03-20'),            // hoy → 0-30
      c('D', '2026-06-19'),            // +91 → fuera
      c('E', '2026-03-25', false),     // no vigente
    ] })).contratos
    expect(f.map(x => [x.id, x.diasRestantes, x.cubeta])).toEqual([
      ['C', -2, 'vencido'], ['B', 0, '0-30'], ['A', 82, '61-90'],
    ])
  })
  it('evaluaciones: creadas en el periodo o enviadas sin firmar hace más de 30 días', () => {
    const ev = (id: string, estado: string, creada: string, enviada: string | null) =>
      ({ employee_id: id, estado, periodo: '2025', created_at: `${creada}T10:00:00Z`, enviada_el: enviada ? `${enviada}T10:00:00Z` : null })
    const f = armarDetalle(base({ evaluaciones: [
      ev('A', 'borrador', '2026-03-05', null),            // del periodo
      ev('C', 'enviada', '2026-01-01', '2026-02-01'),     // vieja y sin firmar (47 días)
      ev('B', 'firmada', '2026-01-01', '2026-01-02'),     // ni del periodo ni pendiente
    ] })).evaluaciones
    expect(f.map(x => x.id)).toEqual(['C', 'A']) // sin firmar primero
    expect(f[0]).toMatchObject({ sinFirmar30: true, diasDesdeEnvio: 47, periodo: '2025', enviada: '2026-02-01' })
    expect(f[1]).toMatchObject({ sinFirmar30: false, diasDesdeEnvio: null, enviada: null })
  })
  it('evaluaciones: enPeriodo sigue la misma regla que la cifra (fecha de creación dentro del rango, bordes incluidos)', () => {
    const ev = (id: string, estado: string, creadaEl: string, enviada: string | null) =>
      ({ employee_id: id, estado, periodo: '2026', created_at: creadaEl, enviada_el: enviada ? `${enviada}T10:00:00Z` : null })
    const f = armarDetalle(base({ evaluaciones: [
      ev('A', 'enviada', '2026-03-01T06:00:00Z', '2026-03-02'),  // primer día del rango (medianoche en Honduras)
      ev('B', 'firmada', '2026-03-31T23:59:59Z', '2026-03-31'),  // último día del rango
      ev('C', 'enviada', '2026-01-01T10:00:00Z', '2026-02-01'),  // vieja, solo por sin firmar
    ] })).evaluaciones
    const porId = Object.fromEntries(f.map(x => [x.id, x.enPeriodo]))
    expect(porId).toEqual({ A: true, B: true, C: false })
  })
  it('procesos: alta o baja, con estado y fecha objetivo, los sin fecha al final', () => {
    const f = armarDetalle(base({ procesos: [
      { employee_id: 'A', tipo: 'offboarding', estado: 'bloqueado', fecha_objetivo: null },
      { employee_id: 'C', tipo: 'onboarding', estado: 'abierto', fecha_objetivo: '2026-03-25' },
    ] })).procesos
    expect(f.map(x => [x.id, x.tipo, x.fechaObjetivo])).toEqual([
      ['C', 'alta', '2026-03-25'], ['A', 'baja', null],
    ])
  })
})

describe('nada de datos prohibidos', () => {
  it('ninguna clave de ninguna fila habla de salario, diagnóstico ni correo', () => {
    const json = JSON.stringify(armarDetalle(base({ fueraHoy: [{ employeeId: 'A', tipos: ['x'] }] }))).toLowerCase()
    for (const p of ['salario', 'moneda', 'diagnostico', 'medico', 'correo', 'email']) expect(json).not.toContain(p)
  })
})
