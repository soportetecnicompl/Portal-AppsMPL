import { describe, it, expect, vi, afterEach } from 'vitest'
import { armarDatosReclamo, linkCaseSalesforce } from './copiar-datos'

// Id de registro de Salesforce inventado, pero con forma válida (18
// alfanuméricos): `linkCaseSalesforce` valida la forma antes de armar el link.
const CASE_ID = '500X000000000001AA'
const LIGHTNING = 'https://ejemplo.lightning.force.com'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('armarDatosReclamo', () => {
  it('arma el bloque con una línea Campo: valor por dato', () => {
    const texto = armarDatosReclamo({
      caso: 'Reclamo 2026-00001',
      paciente: 'Ana Pérez',
      titular: 'Juan Pérez',
      identidad: '0801-1990-12345',
      poliza: 'POL-1',
      aseguradora: 'Aseguradora de Prueba',
      diagnostico: 'Rinitis',
      monto: 1500.5,
      fecha_gasto: '2026-08-15',
    })
    expect(texto).toBe(
      [
        'Caso Salesforce: Reclamo 2026-00001',
        'Paciente: Ana Pérez',
        'Titular: Juan Pérez',
        'Identidad: 0801-1990-12345',
        'Póliza: POL-1',
        'Aseguradora: Aseguradora de Prueba',
        'Diagnóstico: Rinitis',
        'Monto: L. 1,500.50',
        'Fecha del gasto: 2026-08-15',
      ].join('\n'),
    )
  })

  it('omite las líneas sin valor en vez de mostrar vacíos', () => {
    const texto = armarDatosReclamo({ paciente: 'Juan Pérez', identidad: '', caso: null, monto: null })
    expect(texto).toBe('Paciente: Juan Pérez')
  })
})

describe('linkCaseSalesforce', () => {
  it('arma el link de Lightning con un Id de Case válido', () => {
    vi.stubEnv('NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL', LIGHTNING)
    expect(linkCaseSalesforce(CASE_ID)).toBe(
      `${LIGHTNING}/lightning/r/Case/${CASE_ID}/view`,
    )
  })

  it('no duplica la barra cuando el dominio viene con una al final', () => {
    vi.stubEnv('NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL', `${LIGHTNING}/`)
    expect(linkCaseSalesforce(CASE_ID)).toBe(
      `${LIGHTNING}/lightning/r/Case/${CASE_ID}/view`,
    )
  })

  it('devuelve null sin Id o con un Id que no parece de Salesforce', () => {
    vi.stubEnv('NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL', LIGHTNING)
    expect(linkCaseSalesforce(null)).toBeNull()
    expect(linkCaseSalesforce('')).toBeNull()
    expect(linkCaseSalesforce('Reclamo 2026-00001')).toBeNull()
  })

  it('devuelve null y avisa por consola cuando falta el dominio configurado', () => {
    vi.stubEnv('NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL', '')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(linkCaseSalesforce(CASE_ID)).toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL'))
  })

  it('con un Id inválido no avisa, aunque falte el dominio: no es un error de configuración', () => {
    vi.stubEnv('NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL', '')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(linkCaseSalesforce('Reclamo 2026-00001')).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })
})
