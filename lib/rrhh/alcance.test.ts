import { describe, it, expect } from 'vitest'
import {
  alcanceEquipo,
  alcancePropio,
  alcanceTodos,
  alcanzaA,
  aplicarAlcance,
  cadenaDeMando,
  describirAlcance,
  normalizarEmail,
  requiereVinculoEmpleado,
  tipoAlcanceDeRol,
  type FiltrablePorId,
} from './alcance'
import type { AristaMando } from './types'

/** Doble de prueba del builder de PostgREST: registra los filtros que se le pidieron. */
class ConsultaFalsa implements FiltrablePorId<ConsultaFalsa> {
  llamadas: string[] = []
  eq(columna: string, valor: string) {
    this.llamadas.push(`eq(${columna},${valor})`)
    return this
  }
  in(columna: string, valores: string[]) {
    this.llamadas.push(`in(${columna},[${valores.join('|')}])`)
    return this
  }
}

const aristas = (pares: [string, string | null][]): AristaMando[] =>
  pares.map(([id, jefe_id]) => ({ id, jefe_id }))

describe('tipoAlcanceDeRol', () => {
  it('admin_rrhh, analista_rrhh y auditor ven toda la empresa', () => {
    expect(tipoAlcanceDeRol('admin_rrhh')).toBe('todos')
    expect(tipoAlcanceDeRol('analista_rrhh')).toBe('todos')
    expect(tipoAlcanceDeRol('auditor')).toBe('todos')
  })

  it('jefatura ve su equipo y colaborador solo a sí mismo', () => {
    expect(tipoAlcanceDeRol('jefatura')).toBe('equipo')
    expect(tipoAlcanceDeRol('colaborador')).toBe('propio')
  })

  it('solo los roles de alcance acotado exigen fila en employees', () => {
    expect(requiereVinculoEmpleado('admin_rrhh')).toBe(false)
    expect(requiereVinculoEmpleado('auditor')).toBe(false)
    expect(requiereVinculoEmpleado('jefatura')).toBe(true)
    expect(requiereVinculoEmpleado('colaborador')).toBe(true)
  })
})

describe('constructoras del alcance', () => {
  it('el equipo no puede venir vacío: una jefatura siempre se incluye a sí misma', () => {
    expect(() => alcanceEquipo([])).toThrow(/vacío/)
  })

  it('descarta repetidos y vacíos', () => {
    const a = alcanceEquipo(['a', 'b', 'a', ''])
    expect(a.tipo === 'equipo' && a.employeeIds).toEqual(['a', 'b'])
  })

  it('el alcance propio exige un employee_id', () => {
    expect(() => alcancePropio('  ')).toThrow()
  })
})

describe('cadenaDeMando', () => {
  it('una jefatura sin subordinados se ve solo a sí misma', () => {
    expect(cadenaDeMando(aristas([['jefe', null], ['otro', null]]), 'jefe')).toEqual(['jefe'])
  })

  it('incluye la descendencia completa, no solo el primer nivel', () => {
    const g = aristas([
      ['jefe', null],
      ['sub1', 'jefe'],
      ['sub2', 'jefe'],
      ['nieto', 'sub1'],
      ['ajeno', 'otro'],
    ])
    expect(cadenaDeMando(g, 'jefe').sort()).toEqual(['jefe', 'nieto', 'sub1', 'sub2'])
  })

  it('no incluye al jefe de la jefatura: el alcance baja, no sube', () => {
    const g = aristas([['gerente', null], ['jefe', 'gerente'], ['sub', 'jefe']])
    expect(cadenaDeMando(g, 'jefe').sort()).toEqual(['jefe', 'sub'])
  })

  it('un empleado que no está en el organigrama se ve solo a sí mismo', () => {
    expect(cadenaDeMando([], 'nadie')).toEqual(['nadie'])
  })

  it('CICLO de dos: A jefe de B y B jefe de A — termina y no repite ids', () => {
    const g = aristas([['A', 'B'], ['B', 'A']])
    const r = cadenaDeMando(g, 'A')
    expect(r.sort()).toEqual(['A', 'B'])
    expect(new Set(r).size).toBe(r.length)
  })

  it('CICLO de tres: A→B→C→A — termina y devuelve cada id una sola vez', () => {
    const g = aristas([['A', 'C'], ['B', 'A'], ['C', 'B']])
    const r = cadenaDeMando(g, 'A')
    expect(r.sort()).toEqual(['A', 'B', 'C'])
    expect(new Set(r).size).toBe(3)
  })

  it('AUTO-CICLO: jefe_id igual al id propio no cuenta como arista', () => {
    const g = aristas([['A', 'A'], ['B', 'A']])
    expect(cadenaDeMando(g, 'A').sort()).toEqual(['A', 'B'])
  })

  it('ciclo largo con rama colgada: termina igual', () => {
    const largo: [string, string | null][] = []
    for (let i = 0; i < 500; i++) largo.push([`e${i}`, `e${(i + 499) % 500}`]) // anillo de 500
    largo.push(['hoja', 'e250'])
    const r = cadenaDeMando(aristas(largo), 'e0')
    expect(r.length).toBe(501)
    expect(new Set(r).size).toBe(501)
  })

  it('aristas duplicadas no duplican resultados', () => {
    const g = aristas([['jefe', null], ['sub', 'jefe'], ['sub', 'jefe']])
    expect(cadenaDeMando(g, 'jefe').sort()).toEqual(['jefe', 'sub'])
  })
})

describe('aplicarAlcance — la única línea del módulo que decide qué filas salen', () => {
  it("'todos' no agrega ningún filtro", () => {
    const q = new ConsultaFalsa()
    expect(aplicarAlcance(q, alcanceTodos())).toBe(q)
    expect(q.llamadas).toEqual([])
  })

  it("'equipo' filtra con in() sobre la lista de la cadena de mando", () => {
    const q = new ConsultaFalsa()
    aplicarAlcance(q, alcanceEquipo(['a', 'b']))
    expect(q.llamadas).toEqual(['in(id,[a|b])'])
  })

  it("'propio' filtra con eq() sobre un solo id", () => {
    const q = new ConsultaFalsa()
    aplicarAlcance(q, alcancePropio('yo'))
    expect(q.llamadas).toEqual(['eq(id,yo)'])
  })

  it('acepta la columna de las tablas satélite del expediente', () => {
    const q = new ConsultaFalsa()
    aplicarAlcance(q, alcancePropio('yo'), 'employee_id')
    expect(q.llamadas).toEqual(['eq(employee_id,yo)'])
  })
})

describe('alcanzaA', () => {
  it("'todos' alcanza a cualquiera", () => {
    expect(alcanzaA(alcanceTodos(), 'quien-sea')).toBe(true)
  })

  it("'equipo' alcanza solo a los de la lista", () => {
    const a = alcanceEquipo(['jefe', 'sub'])
    expect(alcanzaA(a, 'sub')).toBe(true)
    expect(alcanzaA(a, 'ajeno')).toBe(false)
  })

  it("'propio' alcanza solo a uno", () => {
    const a = alcancePropio('yo')
    expect(alcanzaA(a, 'yo')).toBe(true)
    expect(alcanzaA(a, 'otro')).toBe(false)
  })
})

describe('describirAlcance', () => {
  it('describe los tres alcances para la franja de rol', () => {
    expect(describirAlcance(alcanceTodos())).toBe('Toda la empresa')
    expect(describirAlcance(alcanceEquipo(['a']))).toBe('Su equipo (1 persona)')
    expect(describirAlcance(alcanceEquipo(['a', 'b']))).toBe('Su equipo (2 personas)')
    expect(describirAlcance(alcancePropio('a'))).toBe('Solo su expediente')
  })
})

describe('normalizarEmail — el vínculo portal_users.email ↔ employees.email', () => {
  it('recorta y baja a minúsculas, igual que getPortalUserByEmail', () => {
    expect(normalizarEmail('  RRHH@MPL.HN ')).toBe('rrhh@mpl.hn')
  })
})
