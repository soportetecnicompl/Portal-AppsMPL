import { describe, it, expect } from 'vitest'
import { armarDatosReclamo, linkCaseSalesforce } from './copiar-datos'

describe('armarDatosReclamo', () => {
  it('arma el bloque con una línea Campo: valor por dato', () => {
    const texto = armarDatosReclamo({
      caso: 'Reclamo 2026-85139',
      paciente: 'Aida Sofia Lara',
      titular: 'Gerardo Lara Watson',
      identidad: '0801-1961-00198',
      poliza: '687180',
      aseguradora: 'Seguros Atlántida',
      diagnostico: 'DERMATITIS',
      monto: 4858.76,
      fecha_gasto: '2026-08-15',
    })
    expect(texto).toBe(
      [
        'Caso Salesforce: Reclamo 2026-85139',
        'Paciente: Aida Sofia Lara',
        'Titular: Gerardo Lara Watson',
        'Identidad: 0801-1961-00198',
        'Póliza: 687180',
        'Aseguradora: Seguros Atlántida',
        'Diagnóstico: DERMATITIS',
        'Monto: L. 4,858.76',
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
    expect(linkCaseSalesforce('500PB00000io5pfYAA')).toBe(
      'https://mpl.lightning.force.com/lightning/r/Case/500PB00000io5pfYAA/view',
    )
  })

  it('devuelve null sin Id o con un Id que no parece de Salesforce', () => {
    expect(linkCaseSalesforce(null)).toBeNull()
    expect(linkCaseSalesforce('')).toBeNull()
    expect(linkCaseSalesforce('Reclamo 2026-85139')).toBeNull()
  })
})
