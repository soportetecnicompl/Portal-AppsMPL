import { describe, it, expect } from 'vitest'
import { aVisible, esConstancia, leerPermiso, TIPOS_TRAMITE, type FilaTramite } from './tipos'

const FILA: FilaTramite = {
  id: '33333333-3333-4333-8333-333333333333', empresa_id: 'emp-mpl',
  employee_id: '11111111-1111-4111-8111-111111111111', tipo: 'constancia_con_sueldo', estado: 'aprobada',
  asunto: 'Constancia de trabajo con sueldo', descripcion: '', solicitante_email: 'ana@mpl.hn',
  datos: { destinatario: 'Banco Atlántida', texto: 'Ana gana HNL 25,000.00 al mes', plantilla_id: 'p1' },
  resuelto_por_email: 'rrhh@mpl.hn', resolucion: '', resuelto_el: '2026-10-15T15:00:00Z',
  documento_id: '44444444-4444-4444-8444-444444444444', ausencia_id: null, numero: '2026-0007',
  created_at: '2026-10-14T15:00:00Z', updated_at: '2026-10-15T15:00:00Z',
}

describe('aVisible', () => {
  it('no lleva el texto resuelto ni nada de datos que no sea el destinatario o el permiso', () => {
    const v = aVisible(FILA)
    expect(JSON.stringify(v)).not.toContain('25,000.00')
    expect(v).not.toHaveProperty('datos')
    expect(v.destinatario).toBe('Banco Atlántida')
    expect(v.documento_id).toBe(FILA.documento_id)
    expect(v.numero).toBe('2026-0007')
  })

  it('un destinatario que no es texto se lee como vacío', () => {
    expect(aVisible({ ...FILA, datos: { destinatario: 42 } }).destinatario).toBe('')
  })

  it('el permiso se lee solo en un permiso especial', () => {
    const datos = { permiso: 'duelo', etiqueta: 'Duelo', desde: '2026-10-19', hasta: '2026-10-21', dias: 3, unidad: 'dias_habiles' }
    expect(aVisible({ ...FILA, tipo: 'permiso_especial', datos }).permiso).toEqual(datos)
    expect(aVisible({ ...FILA, tipo: 'libre', datos }).permiso).toBeNull()
  })
})

describe('leerPermiso', () => {
  it('rechaza datos a medias en vez de inventar', () => {
    expect(leerPermiso({ permiso: 'duelo', dias: '3' })).toBeNull()
    expect(leerPermiso({})).toBeNull()
    expect(leerPermiso({ permiso: 'duelo', etiqueta: 'Duelo', desde: '2026-10-19', hasta: '2026-10-21', dias: 3, unidad: 'otra' })?.unidad)
      .toBe('dias_habiles')
  })
})

describe('esConstancia', () => {
  it('solo los dos modelos', () => {
    expect(TIPOS_TRAMITE.filter(esConstancia)).toEqual(['constancia_sin_sueldo', 'constancia_con_sueldo'])
  })
})
