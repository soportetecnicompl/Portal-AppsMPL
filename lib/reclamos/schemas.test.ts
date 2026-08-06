import { describe, it, expect } from 'vitest'
import { gastosMedicosSchema, crearReclamoGMSchema, adjuntoPendienteSchema, IDENTIDAD_REGEX } from './schemas'
import { MAX_ARCHIVOS } from './adjuntos'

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

describe('adjuntoPendienteSchema', () => {
  it('acepta un metadato válido', () => {
    const r = adjuntoPendienteSchema.safeParse({
      path: 'rec-1/uuid-factura.pdf', nombre: 'factura.pdf', tipo_mime: 'application/pdf', tamano_bytes: 1024,
    })
    expect(r.success).toBe(true)
  })
  it('rechaza un path vacío', () => {
    const r = adjuntoPendienteSchema.safeParse({ path: '', nombre: 'factura.pdf', tipo_mime: 'application/pdf', tamano_bytes: 1024 })
    expect(r.success).toBe(false)
  })
  it('rechaza un tamaño no positivo', () => {
    const r = adjuntoPendienteSchema.safeParse({ path: 'rec-1/x.pdf', nombre: 'x.pdf', tipo_mime: 'application/pdf', tamano_bytes: 0 })
    expect(r.success).toBe(false)
  })
})

describe('crearReclamoGMSchema', () => {
  const BASE = {
    id: '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b',
    afectado_nombre: 'Juan Pérez',
    fecha_gasto: '2026-07-29',
    poliza_numero: 'POL-1',
    aseguradora: 'Ficohsa',
    asegurado_nombre: 'Empresa X',
    asegurado_identidad: '0801-1990-12345',
    datos_tipo: { diagnostico: 'Rinitis', total: 100, detalle_id: 'a0X', dependiente_id: '', certificado: '01' },
  }

  it('acepta un payload completo', () => {
    const r = crearReclamoGMSchema.safeParse(BASE)
    expect(r.success).toBe(true)
  })
  it('rellena adjuntos como lista vacía por defecto, si no se manda', () => {
    const r = crearReclamoGMSchema.parse(BASE)
    expect(r.adjuntos).toEqual([])
  })
  it('acepta un payload con adjuntos válidos', () => {
    const r = crearReclamoGMSchema.safeParse({
      ...BASE,
      adjuntos: [{ path: 'rec-1/x-a.pdf', nombre: 'a.pdf', tipo_mime: 'application/pdf', tamano_bytes: 100 }],
    })
    expect(r.success).toBe(true)
  })
  it('rechaza si algún adjunto tiene un shape inválido', () => {
    const r = crearReclamoGMSchema.safeParse({
      ...BASE,
      adjuntos: [{ path: '', nombre: 'a.pdf', tipo_mime: 'application/pdf', tamano_bytes: 100 }],
    })
    expect(r.success).toBe(false)
  })
  it('rechaza más adjuntos que el tope permitido', () => {
    const adjuntos = Array.from({ length: MAX_ARCHIVOS + 1 }, (_, i) => ({
      path: `rec-1/x-${i}.pdf`, nombre: `${i}.pdf`, tipo_mime: 'application/pdf', tamano_bytes: 100,
    }))
    const r = crearReclamoGMSchema.safeParse({ ...BASE, adjuntos })
    expect(r.success).toBe(false)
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
