import { describe, it, expect } from 'vitest'
import { idsDelConjunto, soloDelConjunto } from './conjunto'

describe('soloDelConjunto', () => {
  const ids = idsDelConjunto([{ id: 'a' }, { id: 'b' }])
  it('deja pasar solo las filas de personas del conjunto', () => {
    const filas = [
      { employee_id: 'a', x: 1 }, { employee_id: 'z', x: 2 }, { employee_id: 'b', x: 3 },
    ]
    expect(soloDelConjunto(filas, ids)).toEqual([{ employee_id: 'a', x: 1 }, { employee_id: 'b', x: 3 }])
  })
  it('con el conjunto vacío no pasa nada: vacío es vacío, no "sin filtro"', () => {
    expect(soloDelConjunto([{ employee_id: 'a' }], idsDelConjunto([]))).toEqual([])
  })
  it('no muta la entrada', () => {
    const filas = [{ employee_id: 'z' }]
    soloDelConjunto(filas, ids)
    expect(filas).toHaveLength(1)
  })
})
