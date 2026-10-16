import { describe, it, expect } from 'vitest'
import { describirPendientes, marcaDeFaltante, resolverMarcadores, sinPendientes } from './marcadores'

const CONOCIDOS = new Set(['nombre', 'puesto'])

describe('resolverMarcadores', () => {
  it('resuelve, marca lo faltante y lo desconocido, y acepta espacios y mayúsculas', () => {
    const r = resolverMarcadores('{{ Nombre }} es {{puesto}} en {{empresa}}', { nombre: 'Ana', puesto: ' ' }, CONOCIDOS)
    expect(r.cuerpo).toBe(`Ana es ${marcaDeFaltante('puesto')} en «DESCONOCIDO: empresa»`)
    expect(r).toMatchObject({ faltantes: ['puesto'], desconocidos: ['empresa'], usados: ['nombre'] })
    expect(sinPendientes(r)).toBe(false)
  })

  it('un valor no se vuelve a resolver aunque traiga llaves', () => {
    const r = resolverMarcadores('{{nombre}}', { nombre: '{{puesto}}' }, CONOCIDOS)
    expect(r.cuerpo).toBe('{{puesto}}')
    expect(r.usados).toEqual(['nombre'])
  })

  it('un valor con llaves de un marcador desconocido tampoco se expande ni se reporta', () => {
    const r = resolverMarcadores('{{nombre}} y {{puesto}}', { nombre: '{{x}}', puesto: 'Jefe' }, CONOCIDOS)
    expect(r.cuerpo).toBe('{{x}} y Jefe')
    expect(r.desconocidos).toEqual([])
  })

  it('un dato nulo o ausente es faltante, nunca blanco', () => {
    const r = resolverMarcadores('{{nombre}}|{{puesto}}', { nombre: null }, CONOCIDOS)
    expect(r.cuerpo).toBe(`${marcaDeFaltante('nombre')}|${marcaDeFaltante('puesto')}`)
    expect(r.faltantes).toEqual(['nombre', 'puesto'])
  })

  it('sin pendientes solo con texto y nada sin resolver', () => {
    expect(sinPendientes(resolverMarcadores('Hola {{nombre}}', { nombre: 'Ana' }, CONOCIDOS))).toBe(true)
    expect(sinPendientes(resolverMarcadores('   ', {}, CONOCIDOS))).toBe(false)
  })

  it('describe lo pendiente para el mensaje de error', () => {
    const r = resolverMarcadores('{{puesto}} {{x}}', {}, CONOCIDOS)
    expect(describirPendientes(r)).toBe('faltan datos: puesto; la plantilla usa marcadores que no existen: x')
    expect(describirPendientes(resolverMarcadores('   ', {}, CONOCIDOS))).toBe('la plantilla está vacía')
  })
})
