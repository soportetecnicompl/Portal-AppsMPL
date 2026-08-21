import { describe, it, expect } from 'vitest'
import { normalizarNombre } from './normalizar'

/**
 * El normalizador decide si el backfill de `employees.dept` fusiona o duplica. Los valores
 * reales del padrón los escribió gente a mano en un <input> de texto libre y llevan tildes y
 * eñes ('Producción', 'Daños'), así que comparar sin normalizar crea un departamento por cada
 * forma de escribir el mismo nombre.
 */
describe('normalizarNombre', () => {
  it('iguala mayúsculas, espacios de sobra y tildes', () => {
    expect(normalizarNombre('  Producción ')).toBe('produccion')
    expect(normalizarNombre('PRODUCCION')).toBe('produccion')
    expect(normalizarNombre('producción')).toBe('produccion')
  })

  it('quita la eñe y los demás diacríticos', () => {
    expect(normalizarNombre('Daños')).toBe('danos')
    expect(normalizarNombre('DAÑOS')).toBe('danos')
  })

  it('colapsa los espacios internos', () => {
    expect(normalizarNombre('Producción   TGA')).toBe('produccion tga')
    expect(normalizarNombre('Recursos  Humanos')).toBe('recursos humanos')
  })

  // El default del formulario y el de la columna son ambos '' (no NULL), así que la mitad del
  // padrón llega con cadena vacía y el backfill tiene que tratarla igual que la ausencia.
  it('trata la cadena vacía, los espacios y el nulo como el mismo caso', () => {
    expect(normalizarNombre('')).toBe('')
    expect(normalizarNombre('   ')).toBe('')
    expect(normalizarNombre(null)).toBe('')
    expect(normalizarNombre(undefined)).toBe('')
  })

  // 'Producción' y 'Producción TGA' coexisten en el padrón real: son dos departamentos, no uno.
  it('no fusiona nombres que solo comparten prefijo', () => {
    expect(normalizarNombre('Producción TGA')).not.toBe(normalizarNombre('Producción'))
  })

  it('es idempotente', () => {
    const una = normalizarNombre('  Gerencia General ')
    expect(normalizarNombre(una)).toBe(una)
  })
})
