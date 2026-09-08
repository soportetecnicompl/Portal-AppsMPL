import { describe, it, expect } from 'vitest'
import { filtrarReclamos, CRITERIOS_VACIOS, montoDe } from './filtros'
import type { Reclamo } from './types'

function reclamo(over: Partial<Reclamo> = {}): Reclamo {
  return {
    id: 'r1', numero: 'REC-2026-00001', tipo_id: 'gastos_medicos', estado: 'nuevo',
    poliza_numero: 'POL-1', aseguradora: 'Aseguradora A', asegurado_nombre: 'Juan Pérez',
    asegurado_identidad: '0801-1990-12345', afectado_nombre: 'Ana Pérez', fecha_gasto: '2026-07-10',
    datos_tipo: { total: 1500 }, sf_reclamo_id: null, sf_case_id: null, sf_sync_estado: 'pendiente', sf_sync_error: null,
    agente_email: 'agente@mpl.hn', creado_por_email: 'user@mpl.hn',
    created_at: '2026-07-20T10:00:00.000Z', updated_at: '2026-07-20T10:00:00.000Z',
    ...over,
  }
}

describe('filtrarReclamos', () => {
  it('sin criterios devuelve todo', () => {
    const rs = [reclamo(), reclamo({ id: 'r2' })]
    expect(filtrarReclamos(rs, CRITERIOS_VACIOS)).toHaveLength(2)
  })

  it('filtra por tipo', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', tipo_id: 'automovil' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, tipo: 'automovil' }).map(r => r.id)).toEqual(['r2'])
  })

  it('filtra por estado', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', estado: 'aprobado' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, estado: 'aprobado' }).map(r => r.id)).toEqual(['r2'])
  })

  it('filtra por agente', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', agente_email: 'otro@mpl.hn' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, agente: 'otro@mpl.hn' }).map(r => r.id)).toEqual(['r2'])
  })

  it('sin agente asignado, el filtro usa a quien creó el reclamo', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', agente_email: null, creado_por_email: 'creador@mpl.hn' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, agente: 'creador@mpl.hn' }).map(r => r.id)).toEqual(['r2'])
  })

  it('el filtro sin asignar encuentra los que no tienen ni agente ni creador', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', agente_email: null, creado_por_email: '' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, agente: '__sin_asignar__' }).map(r => r.id)).toEqual(['r2'])
  })

  it('busca en número, asegurado, identidad, póliza y afectado', () => {
    const rs = [reclamo()]
    for (const q of ['00001', 'juan', '0801', 'POL-1', 'ana']) {
      expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, texto: q })).toHaveLength(1)
    }
  })

  it('la búsqueda ignora mayúsculas y espacios sobrantes', () => {
    expect(filtrarReclamos([reclamo()], { ...CRITERIOS_VACIOS, texto: '  JUAN  ' })).toHaveLength(1)
  })

  it('no encuentra lo que no está', () => {
    expect(filtrarReclamos([reclamo()], { ...CRITERIOS_VACIOS, texto: 'zzz' })).toHaveLength(0)
  })

  it('filtra por rango sobre la fecha del reclamo', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', created_at: '2026-06-01T10:00:00.000Z' })]
    const r = filtrarReclamos(rs, { ...CRITERIOS_VACIOS, campoFecha: 'reclamo', desde: '2026-07-01', hasta: '2026-07-31' })
    expect(r.map(x => x.id)).toEqual(['r1'])
  })

  it('filtra por rango sobre la fecha del gasto', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', fecha_gasto: '2026-01-05' })]
    const r = filtrarReclamos(rs, { ...CRITERIOS_VACIOS, campoFecha: 'gasto', desde: '2026-07-01', hasta: '2026-07-31' })
    expect(r.map(x => x.id)).toEqual(['r1'])
  })

  it('excluye del filtro de gasto los reclamos sin fecha de gasto', () => {
    const rs = [reclamo({ fecha_gasto: null })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, campoFecha: 'gasto', desde: '2026-01-01' })).toHaveLength(0)
  })

  it('combina varios criterios a la vez', () => {
    const rs = [
      reclamo(),
      reclamo({ id: 'r2', estado: 'aprobado' }),
      reclamo({ id: 'r3', estado: 'aprobado', asegurado_nombre: 'Otro' }),
    ]
    const r = filtrarReclamos(rs, { ...CRITERIOS_VACIOS, estado: 'aprobado', texto: 'juan' })
    expect(r.map(x => x.id)).toEqual(['r2'])
  })

  it('ordena por más reciente por defecto', () => {
    const rs = [
      reclamo({ id: 'viejo', created_at: '2026-01-01T00:00:00.000Z' }),
      reclamo({ id: 'nuevo', created_at: '2026-07-01T00:00:00.000Z' }),
    ]
    expect(filtrarReclamos(rs, CRITERIOS_VACIOS).map(r => r.id)).toEqual(['nuevo', 'viejo'])
  })

  it('ordena por más antiguo', () => {
    const rs = [
      reclamo({ id: 'nuevo', created_at: '2026-07-01T00:00:00.000Z' }),
      reclamo({ id: 'viejo', created_at: '2026-01-01T00:00:00.000Z' }),
    ]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, orden: 'antiguo' }).map(r => r.id)).toEqual(['viejo', 'nuevo'])
  })

  it('ordena por monto descendente', () => {
    const rs = [
      reclamo({ id: 'bajo', datos_tipo: { total: 100 } }),
      reclamo({ id: 'alto', datos_tipo: { total: 9000 } }),
    ]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, orden: 'monto' }).map(r => r.id)).toEqual(['alto', 'bajo'])
  })

  it('no muta el arreglo recibido', () => {
    const rs = [reclamo({ id: 'a' }), reclamo({ id: 'b', created_at: '2020-01-01T00:00:00.000Z' })]
    const copia = [...rs]
    filtrarReclamos(rs, { ...CRITERIOS_VACIOS, orden: 'antiguo' })
    expect(rs).toEqual(copia)
  })
})

describe('montoDe', () => {
  it('lee el total de datos_tipo', () => {
    expect(montoDe(reclamo({ datos_tipo: { total: 250.5 } }))).toBe(250.5)
  })

  it('devuelve 0 cuando no hay total', () => {
    expect(montoDe(reclamo({ datos_tipo: {} }))).toBe(0)
  })

  it('convierte un total que llegó como texto', () => {
    expect(montoDe(reclamo({ datos_tipo: { total: '300' } }))).toBe(300)
  })
})
