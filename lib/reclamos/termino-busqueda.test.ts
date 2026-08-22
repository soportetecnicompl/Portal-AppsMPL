import { describe, it, expect } from 'vitest'
import { identidadDelTermino, formatTerminoBusqueda } from './termino-busqueda'

describe('identidadDelTermino', () => {
  it('reconoce una identidad ya formateada', () => {
    expect(identidadDelTermino('0801-1990-12345')).toBe('0801-1990-12345')
  })

  it('formatea una identidad escrita sin guiones', () => {
    expect(identidadDelTermino('0801199012345')).toBe('0801-1990-12345')
  })

  it('acepta espacios como separador', () => {
    expect(identidadDelTermino(' 0801 1990 12345 ')).toBe('0801-1990-12345')
  })

  it('un número de póliza corto no es identidad', () => {
    expect(identidadDelTermino('687180')).toBeNull()
  })

  it('más de 13 dígitos no es identidad', () => {
    expect(identidadDelTermino('08011990123456')).toBeNull()
  })

  it('un nombre no es identidad', () => {
    expect(identidadDelTermino('Juan Pérez')).toBeNull()
  })

  it('una póliza alfanumérica no es identidad aunque tenga dígitos', () => {
    expect(identidadDelTermino('SMH1-1000011094-GM')).toBeNull()
  })
})

describe('formatTerminoBusqueda', () => {
  it('agrega los guiones al completar los 13 dígitos', () => {
    expect(formatTerminoBusqueda('0801199012345')).toBe('0801-1990-12345')
  })

  it('no parte un número de póliza con guiones', () => {
    expect(formatTerminoBusqueda('687180')).toBe('687180')
  })

  it('deja los nombres tal como se escriben', () => {
    expect(formatTerminoBusqueda('lara watson')).toBe('lara watson')
  })
})
