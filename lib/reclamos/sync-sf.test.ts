import { describe, it, expect } from 'vitest'
import { construirFormData, extraerCaseId } from './sync-sf'

const PAYLOAD = {
  identidad: '0801-1990-12345',
  iddetalle: 'a0X000000000001',
  Diagnostico: 'Rinitis',
  total: 1500.5,
  dependienteid: '',
  reclamo_id: 'b7e6a1c2-0000-4000-8000-000000000001',
  creador_email: 'karen.rodriguez@mpl.hn',
  fecha_gasto: '2026-08-22',
}

describe('construirFormData', () => {
  it('manda los campos con los nombres exactos que espera el webhook', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.get('identidad')).toBe('0801-1990-12345')
    expect(fd.get('iddetalle')).toBe('a0X000000000001')
    expect(fd.get('Diagnostico')).toBe('Rinitis')
    expect(fd.get('total')).toBe('1500.5')
  })

  it('omite dependienteid cuando está vacío, porque el flujo espera null', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.has('dependienteid')).toBe(false)
  })

  it('incluye dependienteid cuando tiene valor', () => {
    const fd = construirFormData({ ...PAYLOAD, dependienteid: 'dep-1' }, [])
    expect(fd.get('dependienteid')).toBe('dep-1')
  })

  it('agrega un campo por archivo, numerado', () => {
    const fd = construirFormData(PAYLOAD, [
      { nombre: 'factura.pdf', tipo: 'application/pdf', datos: new Blob(['x']) },
      { nombre: 'receta.jpg', tipo: 'image/jpeg', datos: new Blob(['y']) },
    ])
    expect(fd.has('archivo0')).toBe(true)
    expect(fd.has('archivo1')).toBe(true)
    expect((fd.get('archivo0') as File).name).toBe('factura.pdf')
  })

  it('conserva el nombre original del archivo, que es el que usa Drive', () => {
    const fd = construirFormData(PAYLOAD, [
      { nombre: 'Factura Clínica 2026.pdf', tipo: 'application/pdf', datos: new Blob(['x']) },
    ])
    expect((fd.get('archivo0') as File).name).toBe('Factura Clínica 2026.pdf')
  })

  it('incluye creador_email, con el que el flujo asigna el propietario del Case', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.get('creador_email')).toBe('karen.rodriguez@mpl.hn')
  })

  it('incluye reclamo_id, la llave de dedup del flujo', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.get('reclamo_id')).toBe('b7e6a1c2-0000-4000-8000-000000000001')
  })

  it('incluye fecha_gasto, que el flujo mapea a Fecha del Gasto del Case', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.get('fecha_gasto')).toBe('2026-08-22')
  })

  it('omite fecha_gasto cuando está vacía, porque el flujo espera null', () => {
    const fd = construirFormData({ ...PAYLOAD, fecha_gasto: '' }, [])
    expect(fd.has('fecha_gasto')).toBe(false)
  })
})

describe('extraerCaseId', () => {
  it('extrae el case_id que el flujo devuelve junto al case_number', () => {
    expect(extraerCaseId({ case_number: 'Reclamo 2026-85139', case_id: '500PB00000io5pfYAA', status: 'ok' }))
      .toBe('500PB00000io5pfYAA')
  })

  it('devuelve null cuando la respuesta no trae case_id (flujo viejo o dedup)', () => {
    expect(extraerCaseId({ case_number: 'CASO-PRUEBA-000', status: 'duplicado' })).toBeNull()
    expect(extraerCaseId(null)).toBeNull()
    expect(extraerCaseId({ case_id: '   ' })).toBeNull()
  })

  it('acepta la respuesta envuelta en un arreglo, como extraerSfId', () => {
    expect(extraerCaseId([{ case_id: '500PB00000io5pfYAA' }])).toBe('500PB00000io5pfYAA')
  })
})
