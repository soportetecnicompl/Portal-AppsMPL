import { describe, it, expect } from 'vitest'
import { recortarDetalle, TOPE_FILAS } from './recorte'
import type { DetalleAnalitica } from './detalle'

const vacio = (): DetalleAnalitica => ({
  plantilla: [], altas: [], bajas: [], incompletos: [], ausencias: [], incapacidades: [],
  fueraHoy: [], saldos: [], contratos: [], evaluaciones: [], procesos: [],
})
const filas = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, nombre: `P${i}`, departamento: '', tipos: [] }))

describe('recortarDetalle', () => {
  it('el tope por defecto es 1000', () => { expect(TOPE_FILAS).toBe(1000) })
  it('una lista corta queda entera y su total es su largo', () => {
    const d = { ...vacio(), fueraHoy: filas(3) }
    const r = recortarDetalle(d)
    expect(r.detalle.fueraHoy).toHaveLength(3)
    expect(r.totales.fueraHoy).toBe(3)
  })
  it('una lista de más del tope se recorta, conservando las primeras y el total real', () => {
    const d = { ...vacio(), fueraHoy: filas(1500) }
    const r = recortarDetalle(d)
    expect(r.detalle.fueraHoy).toHaveLength(1000)
    expect(r.detalle.fueraHoy[0]!.id).toBe('p0')
    expect(r.detalle.fueraHoy[999]!.id).toBe('p999')
    expect(r.totales.fueraHoy).toBe(1500)
  })
  it('justo en el tope no se recorta y uno más sí', () => {
    expect(recortarDetalle({ ...vacio(), fueraHoy: filas(1000) }).detalle.fueraHoy).toHaveLength(1000)
    expect(recortarDetalle({ ...vacio(), fueraHoy: filas(1001) }).detalle.fueraHoy).toHaveLength(1000)
  })
  it('acepta otro tope y no muta la entrada', () => {
    const d = { ...vacio(), fueraHoy: filas(10) }
    expect(recortarDetalle(d, 4).detalle.fueraHoy).toHaveLength(4)
    expect(d.fueraHoy).toHaveLength(10)
  })
  it('trae el total de las once listas', () => {
    expect(Object.keys(recortarDetalle(vacio()).totales).sort()).toEqual(Object.keys(vacio()).sort())
  })
})
