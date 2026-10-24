import { describe, it, expect } from 'vitest'
import { rutaAMigaja } from './navegacion'

describe('rutaAMigaja', () => {
  it('en la raíz de portales devuelve solo Portales, sin enlace', () => {
    expect(rutaAMigaja('/portales')).toEqual([{ label: 'Portales' }])
  })

  it('resuelve el grupo Seguros', () => {
    expect(rutaAMigaja('/portales/seguros')).toEqual([
      { label: 'Portales', href: '/portales' },
      { label: 'Seguros' },
    ])
  })

  it('resuelve un módulo dentro de Seguros usando el nombre del catálogo', () => {
    expect(rutaAMigaja('/portales/seguros/reclamos')).toEqual([
      { label: 'Portales', href: '/portales' },
      { label: 'Seguros', href: '/portales/seguros' },
      { label: 'Reclamos' },
    ])
  })

  it('traduce el segmento nuevo a un nombre legible', () => {
    const migas = rutaAMigaja('/portales/seguros/reclamos/nuevo')
    expect(migas[migas.length - 1]).toEqual({ label: 'Nuevo' })
    expect(migas[2]).toEqual({ label: 'Reclamos', href: '/portales/seguros/reclamos' })
  })

  it('omite un identificador uuid en lugar de mostrarlo crudo', () => {
    const migas = rutaAMigaja('/portales/seguros/reclamos/3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b')
    expect(migas.map(m => m.label)).toEqual(['Portales', 'Seguros', 'Reclamos'])
  })

  it('cuando el uuid se omite, Reclamos deja de ser la última miga y conserva su enlace', () => {
    const migas = rutaAMigaja('/portales/seguros/reclamos/3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b')
    expect(migas[2]).toEqual({ label: 'Reclamos', href: '/portales/seguros/reclamos' })
  })

  it('la Migaja de /mis-vacaciones dice "Vacaciones y Permisos"', () => {
    const migas = rutaAMigaja('/portales/rrhh/mis-vacaciones')
    expect(migas[migas.length - 1]).toEqual({ label: 'Vacaciones y Permisos' })
  })

  it('la Migaja de /mis-vacaciones/nueva termina en "Nueva solicitud" sin enlace', () => {
    const migas = rutaAMigaja('/portales/rrhh/mis-vacaciones/nueva')
    expect(migas[migas.length - 2]).toEqual({
      label: 'Vacaciones y Permisos', href: '/portales/rrhh/mis-vacaciones',
    })
    expect(migas[migas.length - 1]).toEqual({ label: 'Nueva solicitud' })
  })

  it('Casos tiene nombre, y en un caso propio queda como nivel enlazado (sin mostrar el id)', () => {
    expect(rutaAMigaja('/portales/rrhh/casos').at(-1)).toEqual({ label: 'Casos' })
    const migas = rutaAMigaja('/portales/rrhh/casos/mis/3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b')
    expect(migas.at(-1)).toEqual({ label: 'Casos', href: '/portales/rrhh/casos' })
    expect(migas.map(m => m.label).join(' ')).not.toMatch(/3f8b7c2e/)
  })

  it('devuelve vacío fuera de portales', () => {
    expect(rutaAMigaja('/')).toEqual([])
  })

  it('ignora la barra final', () => {
    expect(rutaAMigaja('/portales/seguros/')).toEqual(rutaAMigaja('/portales/seguros'))
  })
})
