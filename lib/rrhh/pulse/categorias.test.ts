import { describe, it, expect } from 'vitest'
import { agruparPorCategoria, categoriasExistentes, mismaCategoria, unificarCategoria } from './categorias'

const p = (id: string, categoria: string, orden: number) => ({ id, categoria, orden })

describe('mismaCategoria', () => {
  it('no distingue mayúsculas, tildes ni espacios sobrantes', () => {
    expect(mismaCategoria('Por sede', '  por   SEDE ')).toBe(true)
    expect(mismaCategoria('Comunicación', 'comunicacion')).toBe(true)
    expect(mismaCategoria('Por sede', 'Por área')).toBe(false)
  })
})

describe('agruparPorCategoria', () => {
  it('ordena los grupos por la primera pregunta de cada uno, y dentro de cada grupo por orden', () => {
    const grupos = agruparPorCategoria([
      p('c', 'Por sede', 5), p('a', 'Equipo', 1), p('d', 'Equipo', 3), p('b', 'Por sede', 2),
    ])
    expect(grupos.map(g => g.categoria)).toEqual(['Equipo', 'Por sede'])
    expect(grupos[0]!.preguntas.map(x => x.id)).toEqual(['a', 'd'])
    expect(grupos[1]!.preguntas.map(x => x.id)).toEqual(['b', 'c'])
  })

  it('las preguntas sin categoría van al final, en "Sin categoría", aunque tengan el orden más bajo', () => {
    const grupos = agruparPorCategoria([p('a', '', 0), p('b', 'Equipo', 4), p('c', '   ', 1)])
    expect(grupos.map(g => g.categoria)).toEqual(['Equipo', ''])
    expect(grupos.map(g => g.titulo)).toEqual(['Equipo', 'Sin categoría'])
    expect(grupos[1]!.preguntas.map(x => x.id)).toEqual(['a', 'c'])
  })

  it('es estable: con el mismo orden, respeta el orden en que llegaron', () => {
    const grupos = agruparPorCategoria([p('x', 'Equipo', 1), p('y', 'Equipo', 1), p('z', 'Equipo', 1)])
    expect(grupos[0]!.preguntas.map(q => q.id)).toEqual(['x', 'y', 'z'])
  })

  it('junta las categorías que solo cambian en mayúsculas, tildes o espacios, con la forma de la primera', () => {
    const grupos = agruparPorCategoria([
      p('a', 'Comunicación', 1), p('b', 'comunicacion ', 2), p('c', 'COMUNICACIÓN', 3),
    ])
    expect(grupos).toHaveLength(1)
    expect(grupos[0]!.categoria).toBe('Comunicación')
    expect(grupos[0]!.preguntas.map(q => q.id)).toEqual(['a', 'b', 'c'])
  })

  it('no cambia el arreglo que recibe', () => {
    const entrada = [p('b', 'Equipo', 2), p('a', 'Equipo', 1)]
    agruparPorCategoria(entrada)
    expect(entrada.map(q => q.id)).toEqual(['b', 'a'])
  })
})

describe('unificarCategoria', () => {
  const EXISTENTES = ['Por sede', 'Comunicación', '']

  it('si coincide con una existente salvo mayúsculas, tildes o espacios, usa la existente', () => {
    expect(unificarCategoria('por sede', EXISTENTES)).toBe('Por sede')
    expect(unificarCategoria('  POR   SEDE  ', EXISTENTES)).toBe('Por sede')
    expect(unificarCategoria('comunicacion', EXISTENTES)).toBe('Comunicación')
  })

  it('una categoría nueva se guarda como se escribió, sin espacios sobrantes', () => {
    expect(unificarCategoria('  Liderazgo   de equipo ', EXISTENTES)).toBe('Liderazgo de equipo')
  })

  it('vacía sigue vacía', () => {
    expect(unificarCategoria('   ', EXISTENTES)).toBe('')
  })

  it('la existente se devuelve sin sus espacios sobrantes', () => {
    expect(unificarCategoria('equipo', [' Equipo  '])).toBe('Equipo')
  })
})

describe('categoriasExistentes', () => {
  it('lista cada categoría una vez, en el orden de los grupos, sin la vacía', () => {
    expect(categoriasExistentes([p('a', 'Por sede', 2), p('b', 'equipo', 1), p('c', 'Equipo', 3), p('d', '', 0)]))
      .toEqual(['equipo', 'Por sede'])
  })
})
