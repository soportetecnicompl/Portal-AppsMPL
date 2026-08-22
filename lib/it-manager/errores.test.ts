import { describe, it, expect } from 'vitest'
import { mensajeDeError } from './errores'

describe('mensajeDeError', () => {
  it('propaga tal cual los raise de nuestros triggers (P0001)', () => {
    expect(mensajeDeError({ code: 'P0001', message: 'La licencia Zoom ya no tiene cupo disponible.' }))
      .toBe('La licencia Zoom ya no tiene cupo disponible.')
  })

  it('traduce la violación de unicidad', () => {
    expect(mensajeDeError({ code: '23505', message: 'duplicate key value violates unique constraint' }))
      .toBe('Ese registro ya existe.')
  })

  it('traduce la violación de llave foránea', () => {
    expect(mensajeDeError({ code: '23503' })).toBe('El registro al que apunta ya no existe.')
  })

  it('permite sobreescribir el mensaje de un código concreto', () => {
    expect(mensajeDeError(
      { code: '23505' },
      { porCodigo: { '23505': 'Esa licencia ya está asignada a esa persona.' } },
    )).toBe('Esa licencia ya está asignada a esa persona.')
  })

  it('usa el mensaje por defecto para códigos desconocidos', () => {
    expect(mensajeDeError({ code: 'XX999', message: 'boom' }))
      .toBe('No se pudo completar la operación. Intenta de nuevo.')
  })

  it('acepta un mensaje por defecto propio', () => {
    expect(mensajeDeError({ code: 'XX999' }, { porDefecto: 'No se pudo guardar el equipo.' }))
      .toBe('No se pudo guardar el equipo.')
  })

  it('nunca filtra el texto crudo de Postgres', () => {
    const msg = mensajeDeError({ code: '23505', message: 'duplicate key value violates unique constraint "license_assignments_license_id_employee_id_key"' })
    expect(msg).not.toContain('constraint')
    expect(msg).not.toContain('duplicate')
  })

  it('tolera null y undefined', () => {
    expect(mensajeDeError(null)).toBe('No se pudo completar la operación. Intenta de nuevo.')
    expect(mensajeDeError(undefined)).toBe('No se pudo completar la operación. Intenta de nuevo.')
  })

  it('P0001 sin mensaje cae al genérico', () => {
    expect(mensajeDeError({ code: 'P0001' })).toBe('No se pudo completar la operación. Intenta de nuevo.')
  })
})
