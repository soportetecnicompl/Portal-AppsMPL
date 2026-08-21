import { describe, it, expect } from 'vitest'
import {
  etiquetaEquipo, hijosDe, puedeSerHijo, candidatosAHijo, candidatosAPadre,
  consecuenciasAlAsignar, consecuenciasAlLiberar,
  type EquipoVinculable,
} from './vinculos'

function equipo(p: Partial<EquipoVinculable> & { id: string }): EquipoVinculable {
  return {
    parent_id: null, brand: 'Dell', model: 'X', serie: '', assigned_to_id: null, employee: null,
    ...p,
  }
}

// laptop <- monitor, teclado ;  laptop2 sola ;  dock con mouse
const laptop  = equipo({ id: 'laptop',  brand: 'Dell', model: 'Latitude', serie: 'L1' })
const monitor = equipo({ id: 'monitor', brand: 'Dell', model: 'P2419', serie: 'M1', parent_id: 'laptop' })
const teclado = equipo({ id: 'teclado', brand: 'Logitech', model: 'K120', serie: '', parent_id: 'laptop' })
const laptop2 = equipo({ id: 'laptop2', brand: 'HP', model: 'ProBook', serie: 'L2' })
const dock    = equipo({ id: 'dock',    brand: 'Dell', model: 'WD19', serie: 'D1' })
const mouse   = equipo({ id: 'mouse',   brand: 'Logitech', model: 'MX', serie: '', parent_id: 'dock' })

const TODOS = [laptop, monitor, teclado, laptop2, dock, mouse]

describe('etiquetaEquipo', () => {
  it('incluye la serie cuando existe', () => {
    expect(etiquetaEquipo(monitor)).toBe('Dell P2419 · M1')
  })

  it('sin serie no deja el separador colgando', () => {
    expect(etiquetaEquipo(teclado)).toBe('Logitech K120')
  })

  it('sin modelo no deja espacio doble', () => {
    expect(etiquetaEquipo(equipo({ id: 'x', brand: 'Genérico', model: '', serie: 'S9' })))
      .toBe('Genérico · S9')
  })
})

describe('hijosDe', () => {
  it('devuelve los hijos directos', () => {
    expect(hijosDe(TODOS, 'laptop').map(h => h.id)).toEqual(['monitor', 'teclado'])
  })

  it('un equipo sin hijos devuelve lista vacía', () => {
    expect(hijosDe(TODOS, 'laptop2')).toEqual([])
  })

  it('no devuelve nietos: la jerarquía es de un nivel', () => {
    expect(hijosDe(TODOS, 'monitor')).toEqual([])
  })
})

describe('puedeSerHijo', () => {
  it('un equipo libre puede colgar de otro libre', () => {
    expect(puedeSerHijo(TODOS, 'laptop2', 'laptop')).toBe(true)
  })

  it('un equipo no puede colgar de sí mismo', () => {
    expect(puedeSerHijo(TODOS, 'laptop', 'laptop')).toBe(false)
  })

  it('un equipo que ya tiene padre no puede colgar de otro', () => {
    expect(puedeSerHijo(TODOS, 'monitor', 'laptop2')).toBe(false)
  })

  it('un equipo que ya tiene hijos no puede volverse hijo', () => {
    expect(puedeSerHijo(TODOS, 'dock', 'laptop')).toBe(false)
  })

  it('el padre propuesto no puede ser a su vez hijo de otro', () => {
    expect(puedeSerHijo(TODOS, 'laptop2', 'monitor')).toBe(false)
  })

  it('tolera ids que no existen', () => {
    expect(puedeSerHijo(TODOS, 'fantasma', 'laptop')).toBe(false)
    expect(puedeSerHijo(TODOS, 'laptop2', 'fantasma')).toBe(false)
  })
})

describe('candidatosAHijo', () => {
  it('excluye al propio padre, a los que ya tienen padre y a los que tienen hijos', () => {
    expect(candidatosAHijo(TODOS, 'laptop').map(e => e.id)).toEqual(['laptop2'])
  })

  it('un equipo que ya es padre sigue pudiendo recibir más hijos', () => {
    expect(candidatosAHijo(TODOS, 'dock').map(e => e.id)).toEqual(['laptop2'])
  })
})

describe('candidatosAPadre', () => {
  it('son los equipos sin padre, excluyendo al propio', () => {
    expect(candidatosAPadre(TODOS, 'laptop2').map(e => e.id).sort()).toEqual(['dock', 'laptop'])
  })

  it('un equipo con hijos no puede elegir padre, así que no hay candidatos', () => {
    expect(candidatosAPadre(TODOS, 'dock')).toEqual([])
  })
})

describe('consecuenciasAlAsignar', () => {
  it('enumera los hijos libres que se van a asignar', () => {
    expect(consecuenciasAlAsignar(TODOS, 'laptop')).toEqual([
      'Se asigna también Dell P2419 · M1',
      'Se asigna también Logitech K120',
    ])
  })

  it('avisa aparte de un hijo que hoy tiene otra persona', () => {
    const conDueno = [
      laptop,
      { ...monitor, assigned_to_id: 'ana', employee: { first_name: 'Ana', last_name: 'López' } },
    ]
    expect(consecuenciasAlAsignar(conDueno, 'laptop')).toEqual([
      'Dell P2419 · M1 se le quita a Ana López',
    ])
  })

  it('sin hijos no hay consecuencias', () => {
    expect(consecuenciasAlAsignar(TODOS, 'laptop2')).toEqual([])
  })
})

describe('consecuenciasAlLiberar', () => {
  it('enumera solo los hijos que están asignados', () => {
    const conDueno = [
      laptop,
      { ...monitor, assigned_to_id: 'ana', employee: { first_name: 'Ana', last_name: 'López' } },
      teclado,
    ]
    expect(consecuenciasAlLiberar(conDueno, 'laptop')).toEqual([
      'Se libera también Dell P2419 · M1',
    ])
  })

  it('si ningún hijo está asignado, no hay nada que avisar', () => {
    expect(consecuenciasAlLiberar(TODOS, 'laptop')).toEqual([])
  })
})
