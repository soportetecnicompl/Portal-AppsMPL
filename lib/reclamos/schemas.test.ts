import { describe, it, expect } from 'vitest'
import { gastosMedicosSchema, crearReclamoGMSchema, IDENTIDAD_REGEX } from './schemas'

describe('IDENTIDAD_REGEX', () => {
  it('acepta el formato ####-####-#####', () => {
    expect(IDENTIDAD_REGEX.test('0801-1990-12345')).toBe(true)
  })
  it('rechaza formatos incorrectos', () => {
    expect(IDENTIDAD_REGEX.test('0801199012345')).toBe(false)
  })
})

describe('gastosMedicosSchema', () => {
  it('acepta datos válidos', () => {
    const r = gastosMedicosSchema.safeParse({
      diagnostico: 'Rinitis', total: 1500.5, detalle_id: 'a0X000', dependiente_id: '', certificado: '01',
    })
    expect(r.success).toBe(true)
  })
  it('rechaza diagnóstico vacío', () => {
    const r = gastosMedicosSchema.safeParse({ diagnostico: '', total: 100, detalle_id: 'a0X' })
    expect(r.success).toBe(false)
  })
  it('rechaza total no positivo', () => {
    const r = gastosMedicosSchema.safeParse({ diagnostico: 'X', total: 0, detalle_id: 'a0X' })
    expect(r.success).toBe(false)
  })
  it('rechaza sin detalle_id', () => {
    const r = gastosMedicosSchema.safeParse({ diagnostico: 'X', total: 10, detalle_id: '' })
    expect(r.success).toBe(false)
  })
  it('rechaza total no numérico con el mensaje en español', () => {
    const r = gastosMedicosSchema.safeParse({ diagnostico: 'X', detalle_id: 'a0X' })
    expect(r.success).toBe(false)
    if (!r.success) {
      const totalIssue = r.error.issues.find(i => i.path[0] === 'total')
      expect(totalIssue?.message).toBe('El monto es requerido')
    }
  })
  it('rellena dependiente_id y certificado como vacíos por defecto', () => {
    const r = gastosMedicosSchema.parse({ diagnostico: 'X', total: 10, detalle_id: 'a0X' })
    expect(r.dependiente_id).toBe('')
    expect(r.certificado).toBe('')
  })
})

describe('crearReclamoGMSchema', () => {
  it('acepta un payload completo', () => {
    const r = crearReclamoGMSchema.safeParse({
      id: '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b',
      afectado_nombre: 'Juan Pérez',
      fecha_gasto: '2026-07-29',
      poliza_numero: 'POL-1',
      aseguradora: 'Ficohsa',
      asegurado_nombre: 'Empresa X',
      asegurado_identidad: '0801-1990-12345',
      datos_tipo: { diagnostico: 'Rinitis', total: 100, detalle_id: 'a0X', dependiente_id: '', certificado: '01' },
    })
    expect(r.success).toBe(true)
  })
  it('rechaza afectado vacío', () => {
    const r = crearReclamoGMSchema.safeParse({
      id: '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b',
      afectado_nombre: '', fecha_gasto: '2026-07-29', poliza_numero: '', aseguradora: '', asegurado_nombre: '', asegurado_identidad: '',
      datos_tipo: { diagnostico: 'X', total: 100, detalle_id: 'a0X' },
    })
    expect(r.success).toBe(false)
  })
  it('rechaza la fecha del gasto ausente o mal formada', () => {
    const base = {
      id: '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b',
      afectado_nombre: 'Juan Pérez', poliza_numero: '', aseguradora: '', asegurado_nombre: '', asegurado_identidad: '',
      datos_tipo: { diagnostico: 'X', total: 100, detalle_id: 'a0X' },
    }
    expect(crearReclamoGMSchema.safeParse(base).success).toBe(false)
    expect(crearReclamoGMSchema.safeParse({ ...base, fecha_gasto: '29/07/2026' }).success).toBe(false)
  })
})
