import { describe, it, expect } from 'vitest'
import { identidadAsegurado } from './identidad'

describe('identidadAsegurado', () => {
  it('usa la identidad de la póliza cuando el flujo la devuelve', () => {
    expect(identidadAsegurado({ identidad: '0601-1990-12345' }, '0801-1985-00001')).toBe('0601-1990-12345')
  })

  // El flujo mapea `identidad` desde Identidad_texto__c, que en Salesforce
  // viene nulo: sin este respaldo el reclamo viaja sin identidad y el flujo
  // responde 403.
  it('cae a la identidad buscada cuando el flujo la devuelve vacía', () => {
    expect(identidadAsegurado({ identidad: '' }, '0801-1985-00001')).toBe('0801-1985-00001')
  })

  it('cae a la identidad buscada cuando el campo no viene', () => {
    expect(identidadAsegurado({}, '0801-1985-00001')).toBe('0801-1985-00001')
  })

  it('trata una identidad en blanco como vacía', () => {
    expect(identidadAsegurado({ identidad: '   ' }, '0801-1985-00001')).toBe('0801-1985-00001')
  })

  it('devuelve vacío cuando no hay ninguna de las dos', () => {
    expect(identidadAsegurado({ identidad: '' }, '  ')).toBe('')
  })

  // Con la búsqueda ampliada el término puede ser un nombre o un número de
  // póliza: eso NO es una identidad y no debe guardarse como tal (el flujo de
  // reclamos la valida contra la póliza y respondería 403 para siempre).
  it('no cae al término buscado cuando es un nombre', () => {
    expect(identidadAsegurado({ identidad: '' }, 'lara watson')).toBe('')
  })

  it('no cae al término buscado cuando es un número de póliza', () => {
    expect(identidadAsegurado({ identidad: '' }, '687180')).toBe('')
  })

  it('cae al término formateándolo cuando es una identidad sin guiones', () => {
    expect(identidadAsegurado({ identidad: '' }, '0801199012345')).toBe('0801-1990-12345')
  })
})
