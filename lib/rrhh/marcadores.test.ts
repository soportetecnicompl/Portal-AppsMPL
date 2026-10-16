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

  it('un marcador mal formado no pasa como literal: es desconocido y deja marca visible', () => {
    for (const mal of ['{{nómbre}}', '{{nombre completo}}', '{{}}', '{{ a-b }}']) {
      const r = resolverMarcadores(`Hola ${mal}`, { nombre: 'Ana' }, CONOCIDOS)
      expect(r.desconocidos).toHaveLength(1)
      expect(r.cuerpo).not.toContain('{{')
      expect(r.cuerpo).toContain('«DESCONOCIDO: ')
      expect(sinPendientes(r)).toBe(false)
    }
    expect(resolverMarcadores('{{nómbre}}', {}, CONOCIDOS).cuerpo).toBe('«DESCONOCIDO: nómbre»')
    expect(resolverMarcadores('{{ nombre completo }}', {}, CONOCIDOS).cuerpo).toBe('«DESCONOCIDO: nombre completo»')
  })

  it('con un marcador válido y uno mal formado reporta exactamente el mal formado', () => {
    const r = resolverMarcadores('{{nombre}} {{nombre completo}}', { nombre: 'Ana' }, CONOCIDOS)
    expect(r).toMatchObject({ faltantes: [], desconocidos: ['nombre completo'], usados: ['nombre'] })
    expect(r.cuerpo).toBe('Ana «DESCONOCIDO: nombre completo»')
  })

  it('las llaves dentro de un DATO no se escanean', () => {
    const r = resolverMarcadores('{{nombre}}', { nombre: '{{nómbre}} {{}}' }, CONOCIDOS)
    expect(r.cuerpo).toBe('{{nómbre}} {{}}')
    expect(r.desconocidos).toEqual([])
  })

  it('llaves triples: se resuelve el interior como siempre y quedan las llaves de fuera', () => {
    expect(resolverMarcadores('{{{nombre}}}', { nombre: 'Ana' }, CONOCIDOS).cuerpo).toBe('{Ana}')
  })

  it('un span enorme mal formado no inunda la salida', () => {
    const r = resolverMarcadores(`{{${'x y '.repeat(100)}}}`, {}, CONOCIDOS)
    expect(r.cuerpo.length).toBeLessThan(80)
    expect(r.desconocidos).toHaveLength(1)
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
