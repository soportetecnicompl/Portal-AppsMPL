import { describe, it, expect } from 'vitest'
import {
  ausentismoPorDepartamento, cuentaComoAusentismo, desgloseAusenciasPorTipo, diasDeAusentismo,
  incapacidadesPorTipo, serieMensual, tasaDeAusentismo, type AusenciaAnalitica,
} from './ausentismo'

const a = (employee_id: string, fecha: string, tipo: string, departamentoId: string | null = 'd1'): AusenciaAnalitica =>
  ({ employee_id, fecha, tipo, departamentoId })

const R = { desde: '2026-03-01', hasta: '2026-03-31' }

describe('cuentaComoAusentismo', () => {
  it('cuentan permisos, incapacidad y faltas; no cuentan vacaciones ni home office', () => {
    for (const t of ['permiso_con_sueldo', 'permiso_sin_sueldo', 'incapacidad', 'falta_injustificada']) {
      expect(cuentaComoAusentismo(t)).toBe(true)
    }
    for (const t of ['vacaciones', 'home_office', 'otro_tipo_nuevo']) {
      expect(cuentaComoAusentismo(t)).toBe(false)
    }
  })
})

describe('diasDeAusentismo', () => {
  it('cuenta las filas del rango que cuentan, una fila es un día', () => {
    const filas = [
      a('1', '2026-03-02', 'incapacidad'),
      a('1', '2026-03-03', 'incapacidad'),
      a('2', '2026-03-04', 'vacaciones'),       // no cuenta
      a('3', '2026-02-28', 'incapacidad'),      // fuera del rango
      a('3', '2026-03-31', 'falta_injustificada'), // último día, entra
    ]
    expect(diasDeAusentismo(filas, R)).toBe(3)
  })
})

describe('tasaDeAusentismo', () => {
  it('días entre plantilla promedio por días hábiles', () => {
    expect(tasaDeAusentismo(10, 50, 20)).toBeCloseTo(0.01)
  })
  it('sin plantilla o sin días hábiles no hay tasa: null', () => {
    expect(tasaDeAusentismo(10, 0, 20)).toBeNull()
    expect(tasaDeAusentismo(10, 50, 0)).toBeNull()
  })
})

describe('serieMensual', () => {
  it('rellena con cero los meses sin ausencias y cuenta solo lo que cuenta dentro del rango', () => {
    const rango = { desde: '2026-01-15', hasta: '2026-03-10' }
    const filas = [
      a('1', '2026-01-20', 'incapacidad'),
      a('1', '2026-03-02', 'permiso_con_sueldo'),
      a('1', '2026-03-03', 'vacaciones'),       // no cuenta
      a('1', '2026-01-10', 'incapacidad'),      // antes del rango
    ]
    expect(serieMensual(filas, rango)).toEqual([
      { mes: '2026-01', dias: 1 },
      { mes: '2026-02', dias: 0 },
      { mes: '2026-03', dias: 1 },
    ])
  })
})

describe('desgloseAusenciasPorTipo', () => {
  it('separa lo que cuenta de lo que es contexto y omite los tipos sin días', () => {
    const filas = [
      a('1', '2026-03-02', 'incapacidad'),
      a('1', '2026-03-03', 'incapacidad'),
      a('2', '2026-03-04', 'vacaciones'),
    ]
    expect(desgloseAusenciasPorTipo(filas, R)).toEqual([
      { tipo: 'incapacidad', dias: 2, cuenta: true },
      { tipo: 'vacaciones', dias: 1, cuenta: false },
    ])
  })
})

describe('ausentismoPorDepartamento', () => {
  it('suma solo lo que cuenta, por departamento, de mayor a menor', () => {
    const filas = [
      a('1', '2026-03-02', 'incapacidad', 'd1'),
      a('2', '2026-03-02', 'incapacidad', 'd2'),
      a('2', '2026-03-03', 'incapacidad', 'd2'),
      a('3', '2026-03-03', 'vacaciones', 'd1'),    // no cuenta
      a('4', '2026-03-04', 'falta_injustificada', null),
    ]
    expect(ausentismoPorDepartamento(filas, R)).toEqual([
      { clave: 'd2', valor: 2 },
      { clave: 'd1', valor: 1 },
      { clave: null, valor: 1 },
    ])
  })
})

describe('incapacidadesPorTipo', () => {
  const inc = (tipo: string, desde: string, hasta: string, estado = 'registrada') =>
    ({ employee_id: '1', tipo, desde, hasta, estado })

  it('cuenta casos que tocan el rango y los días de solape (corridos)', () => {
    const r = incapacidadesPorTipo([inc('enfermedad', '2026-02-25', '2026-03-05')], R)
    expect(r).toEqual([{ tipo: 'enfermedad', casos: 1, dias: 5 }])
  })
  it('una incapacidad fuera del rango no cuenta', () => {
    expect(incapacidadesPorTipo([inc('enfermedad', '2026-04-01', '2026-04-05')], R)).toEqual([])
  })
  it('solo cuenta la registrada: ni reportada ni anulada', () => {
    expect(incapacidadesPorTipo([
      inc('enfermedad', '2026-03-02', '2026-03-03', 'reportada'),
      inc('enfermedad', '2026-03-02', '2026-03-03', 'anulada'),
    ], R)).toEqual([])
  })
  it('agrupa por tipo', () => {
    const r = incapacidadesPorTipo([
      inc('enfermedad', '2026-03-02', '2026-03-03'),
      inc('enfermedad', '2026-03-10', '2026-03-10'),
      inc('maternidad', '2026-03-01', '2026-03-31'),
    ], R)
    expect(r).toEqual([
      { tipo: 'maternidad', casos: 1, dias: 31 },
      { tipo: 'enfermedad', casos: 2, dias: 3 },
    ])
  })
})

describe('un día de una persona cuenta una sola vez', () => {
  const doble = [
    a('1', '2026-03-02', 'permiso_con_sueldo'),
    a('1', '2026-03-02', 'incapacidad'),
  ]
  it('misma persona, misma fecha, dos tipos que cuentan: un día', () => {
    expect(diasDeAusentismo(doble, R)).toBe(1)
    expect(serieMensual(doble, R)).toEqual([{ mes: '2026-03', dias: 1 }])
    expect(ausentismoPorDepartamento(doble, R)).toEqual([{ clave: 'd1', valor: 1 }])
  })
  it('dos personas distintas el mismo día: dos días', () => {
    const filas = [a('1', '2026-03-02', 'incapacidad'), a('2', '2026-03-02', 'incapacidad')]
    expect(diasDeAusentismo(filas, R)).toBe(2)
  })
  it('la misma persona en dos fechas distintas: dos días', () => {
    const filas = [a('1', '2026-03-02', 'incapacidad'), a('1', '2026-03-03', 'incapacidad')]
    expect(diasDeAusentismo(filas, R)).toBe(2)
  })
  it('el desglose por tipo sigue contando por fila', () => {
    expect(desgloseAusenciasPorTipo(doble, R)).toEqual([
      { tipo: 'permiso_con_sueldo', dias: 1, cuenta: true },
      { tipo: 'incapacidad', dias: 1, cuenta: true },
    ])
  })
  it('un tipo que cuenta más vacaciones el mismo día: un día', () => {
    const filas = [a('1', '2026-03-02', 'incapacidad'), a('1', '2026-03-02', 'vacaciones')]
    expect(diasDeAusentismo(filas, R)).toBe(1)
  })
})
