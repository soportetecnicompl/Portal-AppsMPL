import { describe, it, expect } from 'vitest'
import {
  MAX_BYTES, agruparPorVencimiento, diasHasta, estadoVencimiento,
  formaValidaDePath, perteneceAlColaborador, rutaDocumento, validarDocumento,
} from './documentos'

const EMP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const OTRO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const UUID = '11111111-2222-3333-4444-555555555555'
const HOY = '2026-08-21'

describe('estadoVencimiento', () => {
  it('un documento sin fecha de vencimiento no vence', () => {
    expect(estadoVencimiento(null, HOY)).toBe('no_vence')
  })

  /**
   * Un documento que vence HOY todavía sirve hoy. Tratarlo como vencido haría que RRHH persiga
   * a alguien por un carné que aún es válido, y peor: haría que el tablero mienta el día exacto
   * en que importa.
   */
  it('el que vence hoy no está vencido: está por vencer', () => {
    expect(estadoVencimiento(HOY, HOY)).toBe('por_vencer_30')
  })

  it('ayer está vencido', () => {
    expect(estadoVencimiento('2026-08-20', HOY)).toBe('vencido')
  })

  it('los cortes de 30, 60 y 90 días caen donde deben', () => {
    expect(estadoVencimiento('2026-09-20', HOY)).toBe('por_vencer_30') // 30 días exactos
    expect(estadoVencimiento('2026-09-21', HOY)).toBe('por_vencer_60') // 31
    expect(estadoVencimiento('2026-10-20', HOY)).toBe('por_vencer_60') // 60 exactos
    expect(estadoVencimiento('2026-10-21', HOY)).toBe('por_vencer_90') // 61
    expect(estadoVencimiento('2026-11-19', HOY)).toBe('por_vencer_90') // 90 exactos
    expect(estadoVencimiento('2026-11-20', HOY)).toBe('vigente')       // 91
  })

  /**
   * Comparar las fechas como texto ISO en vez de como objetos Date es deliberado: elimina de
   * raíz los errores de zona horaria. Una fecha de Postgres llega como 'YYYY-MM-DD' y en ese
   * formato el orden alfabético ES el orden cronológico.
   */
  it('cruza fin de mes y fin de año sin corrimientos', () => {
    expect(estadoVencimiento('2027-01-01', '2026-12-31')).toBe('por_vencer_30')
    expect(estadoVencimiento('2026-12-31', '2027-01-01')).toBe('vencido')
    expect(estadoVencimiento('2028-02-29', '2028-02-28')).toBe('por_vencer_30') // año bisiesto
  })
})

describe('diasHasta', () => {
  it('cuenta los días en las dos direcciones', () => {
    expect(diasHasta('2026-08-21', HOY)).toBe(0)
    expect(diasHasta('2026-08-31', HOY)).toBe(10)
    expect(diasHasta('2026-08-11', HOY)).toBe(-10)
  })

  it('no se corre en el cambio de año ni en bisiesto', () => {
    expect(diasHasta('2027-01-01', '2026-12-31')).toBe(1)
    expect(diasHasta('2028-03-01', '2028-02-28')).toBe(2) // 2028 es bisiesto
  })
})

describe('agruparPorVencimiento', () => {
  const docs = [
    { id: '1', fecha_vencimiento: '2026-08-01' }, // vencido
    { id: '2', fecha_vencimiento: '2026-08-30' }, // 30
    { id: '3', fecha_vencimiento: '2026-10-01' }, // 60
    { id: '4', fecha_vencimiento: '2027-01-01' }, // vigente
    { id: '5', fecha_vencimiento: null },         // no vence
  ]

  it('reparte cada documento en su grupo', () => {
    const g = agruparPorVencimiento(docs, HOY)
    expect(g.vencidos.map(d => d.id)).toEqual(['1'])
    expect(g.porVencer30.map(d => d.id)).toEqual(['2'])
    expect(g.porVencer60.map(d => d.id)).toEqual(['3'])
    expect(g.vigentes.map(d => d.id)).toEqual(['4', '5'])
  })

  it('ordena los urgentes primero: lo que vence antes va antes', () => {
    const g = agruparPorVencimiento([
      { id: 'tarde', fecha_vencimiento: '2026-08-15' },
      { id: 'temprano', fecha_vencimiento: '2026-08-01' },
    ], HOY)
    expect(g.vencidos.map(d => d.id)).toEqual(['temprano', 'tarde'])
  })

  it('cuenta cuántos requieren atención', () => {
    expect(agruparPorVencimiento(docs, HOY).requierenAtencion).toBe(2) // vencido + 30 días
  })
})

describe('validarDocumento', () => {
  it('acepta un PDF de tamaño normal', () => {
    expect(validarDocumento('contrato.pdf', 'application/pdf', 500_000)).toEqual({ ok: true })
  })

  it('rechaza el vacío, el enorme y el tipo no permitido', () => {
    expect(validarDocumento('x.pdf', 'application/pdf', 0).ok).toBe(false)
    expect(validarDocumento('x.pdf', 'application/pdf', MAX_BYTES + 1).ok).toBe(false)
    expect(validarDocumento('x.exe', 'application/x-msdownload', 100).ok).toBe(false)
  })

  it('rechaza el que no tiene nombre', () => {
    expect(validarDocumento('   ', 'application/pdf', 100).ok).toBe(false)
  })
})

describe('rutaDocumento', () => {
  it('agrupa por colaborador y prefija con un uuid', () => {
    expect(rutaDocumento(EMP, 'Contrato Laboral.pdf', UUID))
      .toBe(`${EMP}/${UUID}-Contrato_Laboral.pdf`)
  })

  it('limpia los caracteres que romperían el path', () => {
    expect(rutaDocumento(EMP, '../../etc/passwd', UUID)).toBe(`${EMP}/${UUID}-.._.._etc_passwd`)
  })

  it('conserva la extensión en minúsculas y recorta nombres largos', () => {
    const largo = 'a'.repeat(200) + '.PDF'
    const ruta = rutaDocumento(EMP, largo, UUID)
    expect(ruta.endsWith('.pdf')).toBe(true)
    expect(ruta.length).toBeLessThan(150)
  })
})

/**
 * Las dos defensas que se copian del precedente de reclamos. Sin `perteneceAlColaborador`, un
 * cliente manipulado podría registrar bajo un colaborador el documento de OTRO — y el borrado
 * se llevaría después el archivo ajeno.
 */
describe('perteneceAlColaborador y formaValidaDePath', () => {
  it('acepta solo lo que vive bajo la carpeta del colaborador', () => {
    expect(perteneceAlColaborador(`${EMP}/${UUID}-x.pdf`, EMP)).toBe(true)
    expect(perteneceAlColaborador(`${OTRO}/${UUID}-x.pdf`, EMP)).toBe(false)
  })

  it('no se deja engañar por un prefijo parecido', () => {
    expect(perteneceAlColaborador(`${EMP}-malicioso/${UUID}-x.pdf`, EMP)).toBe(false)
    expect(perteneceAlColaborador(`otro/${EMP}/x.pdf`, EMP)).toBe(false)
  })

  it('exige la forma exacta que produce rutaDocumento', () => {
    expect(formaValidaDePath(`${EMP}/${UUID}-x.pdf`)).toBe(true)
    expect(formaValidaDePath(`${EMP}/sin-uuid.pdf`)).toBe(false)
    expect(formaValidaDePath('no-es-uuid/x.pdf')).toBe(false)
    expect(formaValidaDePath(`${EMP}/sub/carpeta/x.pdf`)).toBe(false)
    expect(formaValidaDePath(EMP)).toBe(false)
  })
})
