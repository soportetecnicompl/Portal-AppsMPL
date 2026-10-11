import { describe, it, expect } from 'vitest'
import {
  porVencer, saldoPorDepartamento, saldoTotal, sobreUmbral, UMBRAL_SALDO_DIAS, type SaldoAnalitico,
} from './vacaciones'

const s = (
  id: string, disponible: number, departamentoId: string | null = 'd1',
  vencimiento: SaldoAnalitico['vencimiento'] = null,
): SaldoAnalitico => ({ employee_id: id, departamentoId, disponible, vencimiento })

describe('saldos', () => {
  it('suma el total y por departamento, de mayor a menor', () => {
    const items = [s('1', 10, 'd1'), s('2', 5, 'd2'), s('3', 7, 'd1'), s('4', 2, null)]
    expect(saldoTotal(items)).toBe(24)
    expect(saldoPorDepartamento(items)).toEqual([
      { clave: 'd1', valor: 17 }, { clave: 'd2', valor: 5 }, { clave: null, valor: 2 },
    ])
  })
  it('un saldo negativo (adelanto) resta, no se esconde', () => {
    expect(saldoTotal([s('1', 10), s('2', -3)])).toBe(7)
  })
})

describe('sobreUmbral', () => {
  it('es estrictamente más que el umbral: 30 no, 31 sí', () => {
    expect(UMBRAL_SALDO_DIAS).toBe(30)
    const r = sobreUmbral([s('a', 30), s('b', 31), s('c', 12)])
    expect(r.map(x => x.employee_id)).toEqual(['b'])
  })
})

describe('porVencer', () => {
  const HOY = '2026-03-01'
  const v = (fecha: string) => ({ numero: 1, dias: 8, fecha })
  it('incluye hasta 90 días y excluye el 91', () => {
    const items = [
      s('hoy', 5, 'd1', v('2026-03-01')),
      s('90', 5, 'd1', v('2026-05-30')),   // +90 días
      s('91', 5, 'd1', v('2026-05-31')),   // +91 días
      s('sin', 5, 'd1', null),
    ]
    expect(porVencer(items, HOY).map(x => x.employee_id)).toEqual(['hoy', '90'])
  })
  it('un vencimiento ya pasado no es "por vencer": ayer no, hoy y +90 sí', () => {
    const items = [
      s('ayer', 5, 'd1', v('2026-02-28')),  // -1 día
      s('hoy', 5, 'd1', v('2026-03-01')),   // 0
      s('90', 5, 'd1', v('2026-05-30')),    // +90
    ]
    expect(porVencer(items, HOY).map(x => x.employee_id)).toEqual(['hoy', '90'])
  })
  it('ordena por fecha de vencimiento', () => {
    const items = [s('b', 5, 'd1', v('2026-04-10')), s('a', 5, 'd1', v('2026-03-10'))]
    expect(porVencer(items, HOY).map(x => x.employee_id)).toEqual(['a', 'b'])
  })
})
