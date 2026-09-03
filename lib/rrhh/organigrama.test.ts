import { describe, it, expect } from 'vitest'
import {
  agruparPorDepartamento, antiguedad, construirArbol, crearíaCiclo, diasVacacionesPorAntiguedad,
  lineaDeMando, textoAntiguedad,
} from './organigrama'

const n = (id: string, jefe_id: string | null = null) => ({ id, jefe_id })

describe('construirArbol', () => {
  it('arma la jerarquía y anida los niveles', () => {
    const r = construirArbol([n('jefa'), n('a', 'jefa'), n('b', 'jefa'), n('nieto', 'a')])
    expect(r.raices).toHaveLength(1)
    expect(r.raices[0].dato.id).toBe('jefa')
    expect(r.raices[0].hijos.map(h => h.dato.id)).toEqual(['a', 'b'])
    expect(r.raices[0].hijos[0].hijos.map(h => h.dato.id)).toEqual(['nieto'])
  })

  /**
   * El estado REAL del padrón hoy: los 44 colaboradores tienen jefe_id en NULL. Sin este caso
   * cubierto, la pantalla del organigrama saldría a producción sin haberse probado nunca contra
   * los datos que de verdad tiene.
   */
  it('sin jerarquía devuelve una lista plana, no un árbol vacío', () => {
    const r = construirArbol([n('a'), n('b'), n('c')])
    expect(r.raices).toHaveLength(3)
    expect(r.raices.every(x => x.hijos.length === 0)).toBe(true)
    expect(r.sinJefe).toBe(3)
    expect(r.recortadas).toBe(0)
  })

  /**
   * Cuando el alcance es 'equipo', el jefe de la propia jefatura NO está en el conjunto. Eso no
   * es un dato corrupto: es el recorte del alcance, y la jefatura tiene que aparecer como raíz de
   * su propia vista en vez de desaparecer.
   */
  it('quien tiene jefe fuera del conjunto es raíz recortada, no se pierde', () => {
    const r = construirArbol([n('jefa', 'gerente-que-no-veo'), n('a', 'jefa')])
    expect(r.raices.map(x => x.dato.id)).toEqual(['jefa'])
    expect(r.recortadas).toBe(1)
    expect(r.sinJefe).toBe(0)
  })

  /**
   * EL CASO QUE IMPORTA. Un ciclo A→B→A no se alcanza desde ninguna raíz, así que un constructor
   * ingenuo lo PIERDE en silencio: la pantalla mostraría menos gente de la que hay y nadie se
   * daría cuenta. El CHECK de la base corta el auto-ciclo pero no el de dos.
   */
  it('los nodos en un ciclo se reportan, no se pierden', () => {
    const r = construirArbol([n('a', 'b'), n('b', 'a'), n('suelto')])
    expect(r.enCiclo.map(x => x.id).sort()).toEqual(['a', 'b'])
    expect(r.raices.map(x => x.dato.id)).toEqual(['suelto'])
  })

  it('un ciclo de tres también se detecta', () => {
    const r = construirArbol([n('a', 'b'), n('b', 'c'), n('c', 'a')])
    expect(r.enCiclo.map(x => x.id).sort()).toEqual(['a', 'b', 'c'])
    expect(r.raices).toHaveLength(0)
  })

  it('un subárbol colgado de un ciclo también queda reportado', () => {
    const r = construirArbol([n('a', 'b'), n('b', 'a'), n('hijo', 'a')])
    expect(r.enCiclo.map(x => x.id).sort()).toEqual(['a', 'b', 'hijo'])
  })

  /**
   * El invariante que garantiza que NADIE se pierde: todo nodo está en el árbol o está reportado.
   * Es la propiedad que hace confiable la pantalla.
   */
  it('nadie se pierde: en el árbol + en ciclo = total', () => {
    const casos = [
      [n('a'), n('b', 'a')],
      [n('a', 'b'), n('b', 'a')],
      [n('a'), n('b', 'x'), n('c', 'a'), n('d', 'e'), n('e', 'd')],
      [],
    ]
    for (const caso of casos) {
      const r = construirArbol(caso)
      const contar = (ns: typeof r.raices): number =>
        ns.reduce((s, x) => s + 1 + contar(x.hijos), 0)
      expect(contar(r.raices) + r.enCiclo.length, JSON.stringify(caso)).toBe(caso.length)
      expect(r.total).toBe(caso.length)
    }
  })

  it('no se cuelga con un auto-ciclo, aunque el CHECK de la base lo impida', () => {
    const r = construirArbol([n('a', 'a')])
    expect(r.enCiclo.map(x => x.id)).toEqual(['a'])
  })
})

describe('crearíaCiclo', () => {
  const aristas = [n('gerente'), n('jefa', 'gerente'), n('emp', 'jefa')]

  it('poner a un subordinado como jefe de su jefe crea ciclo', () => {
    expect(crearíaCiclo(aristas, 'jefa', 'emp')).toBe(true)
    expect(crearíaCiclo(aristas, 'gerente', 'emp')).toBe(true) // nieto
  })

  it('ponerse a sí mismo como jefe crea ciclo', () => {
    expect(crearíaCiclo(aristas, 'emp', 'emp')).toBe(true)
  })

  it('una asignación hacia arriba es válida', () => {
    expect(crearíaCiclo(aristas, 'emp', 'gerente')).toBe(false)
  })

  it('una asignación entre ramas distintas es válida', () => {
    const dos = [n('a'), n('a1', 'a'), n('b'), n('b1', 'b')]
    expect(crearíaCiclo(dos, 'b1', 'a1')).toBe(false)
  })
})

/**
 * Escala del artículo 346 del Código del Trabajo. Es el puente al Incremento 2: el saldo de
 * vacaciones se calcula desde acá.
 */
describe('diasVacacionesPorAntiguedad', () => {
  it('antes del primer año no hay derecho', () => {
    expect(diasVacacionesPorAntiguedad(0)).toBe(0)
  })

  it('la escala del artículo 346', () => {
    expect(diasVacacionesPorAntiguedad(1)).toBe(10)
    expect(diasVacacionesPorAntiguedad(2)).toBe(12)
    expect(diasVacacionesPorAntiguedad(3)).toBe(15)
    expect(diasVacacionesPorAntiguedad(4)).toBe(20)
  })

  it('del cuarto año en adelante se mantiene en 20', () => {
    for (const a of [5, 10, 25, 40]) expect(diasVacacionesPorAntiguedad(a)).toBe(20)
  })
})

describe('antiguedad', () => {
  /** `antiguedad` devuelve null sin fecha; en los casos que sí la tienen, esto lo estrecha. */
  const anios = (desde: string, hoy: string) => {
    const a = antiguedad(desde, hoy)
    expect(a, `antiguedad(${desde}, ${hoy}) no debió ser null`).not.toBeNull()
    return a!.anios
  }

  it('cuenta años y meses cumplidos', () => {
    expect(antiguedad('2020-08-21', '2026-08-21')).toEqual({ anios: 6, meses: 0, dias: 0 })
    expect(antiguedad('2020-08-21', '2026-11-21')).toEqual({ anios: 6, meses: 3, dias: 0 })
  })

  it('el día ANTES del aniversario todavía no cuenta el año', () => {
    expect(anios('2020-08-21', '2026-08-20')).toBe(5)
    expect(anios('2020-08-21', '2026-08-21')).toBe(6)
  })

  it('maneja el corte de mes', () => {
    expect(antiguedad('2026-01-31', '2026-03-01')).toEqual({ anios: 0, meses: 1, dias: 1 })
  })

  /**
   * Convención documentada: el aniversario del 29 de febrero en un año no bisiesto es el 28, por
   * el recorte al último día del mes. Es lo habitual y lo más favorable al colaborador —cumple un
   * día antes—, pero es una convención, no algo que el código pueda deducir.
   */
  it('un ingreso el 29 de febrero cumple el 28 en año no bisiesto', () => {
    expect(anios('2024-02-29', '2025-02-27')).toBe(0)
    expect(anios('2024-02-29', '2025-02-28')).toBe(1)
    expect(anios('2024-02-29', '2025-03-01')).toBe(1)
  })

  it('sin fecha de ingreso no inventa antigüedad', () => {
    expect(antiguedad(null, '2026-08-21')).toBeNull()
  })

  it('una fecha futura da cero, no negativo', () => {
    expect(antiguedad('2027-01-01', '2026-08-21')).toEqual({ anios: 0, meses: 0, dias: 0 })
  })
})

describe('textoAntiguedad', () => {
  it('escribe la antigüedad en español', () => {
    expect(textoAntiguedad({ anios: 0, meses: 0, dias: 5 })).toBe('5 días')
    expect(textoAntiguedad({ anios: 0, meses: 1, dias: 0 })).toBe('1 mes')
    expect(textoAntiguedad({ anios: 1, meses: 0, dias: 0 })).toBe('1 año')
    expect(textoAntiguedad({ anios: 6, meses: 3, dias: 0 })).toBe('6 años y 3 meses')
    expect(textoAntiguedad(null)).toBe('Sin fecha de ingreso')
  })
})


// ── La línea de mando: dónde estoy yo ──────────────────────────────────────────

describe('lineaDeMando', () => {
  //  ceo ← gerente ← jefe ← ana        (y beto cuelga del mismo jefe)
  const PADRON = [
    { id: 'ceo',     jefe_id: null },
    { id: 'gerente', jefe_id: 'ceo' },
    { id: 'jefe',    jefe_id: 'gerente' },
    { id: 'ana',     jefe_id: 'jefe' },
    { id: 'beto',    jefe_id: 'jefe' },
  ]

  it('sube desde la persona hasta la raíz, en orden', () => {
    expect(lineaDeMando(PADRON, 'ana')).toEqual(['ana', 'jefe', 'gerente', 'ceo'])
  })

  it('NO incluye a los pares: beto no aparece en la línea de ana', () => {
    // Es la diferencia con `cadenaDeMando`, que baja. Un colaborador ve dónde está, no quiénes son
    // sus compañeros de rama.
    expect(lineaDeMando(PADRON, 'ana')).not.toContain('beto')
  })

  it('NO incluye a los subordinados: la línea de un jefe sube, no baja', () => {
    expect(lineaDeMando(PADRON, 'jefe')).toEqual(['jefe', 'gerente', 'ceo'])
  })

  it('la raíz es su propia línea', () => {
    expect(lineaDeMando(PADRON, 'ceo')).toEqual(['ceo'])
  })

  it('quien no está en el padrón se devuelve a sí mismo, no vacío', () => {
    // Vacío se leería como "no existe" y dejaría la pantalla sin nada que mostrar.
    expect(lineaDeMando(PADRON, 'fantasma')).toEqual(['fantasma'])
  })

  it('un ciclo termina la caminata en vez de colgarla', () => {
    const ciclo = [
      { id: 'a', jefe_id: 'b' },
      { id: 'b', jefe_id: 'a' },
    ]
    expect(lineaDeMando(ciclo, 'a')).toEqual(['a', 'b'])
  })

  it('un auto-ciclo no se repite', () => {
    expect(lineaDeMando([{ id: 'a', jefe_id: 'a' }], 'a')).toEqual(['a'])
  })

  it('no repite ids: cada persona aparece una sola vez', () => {
    const l = lineaDeMando(PADRON, 'ana')
    expect(new Set(l).size).toBe(l.length)
  })

  it('con el padrón vacío devuelve sólo a la persona', () => {
    expect(lineaDeMando([], 'ana')).toEqual(['ana'])
  })
})


// ── Agrupar por departamento ───────────────────────────────────────────────────

describe('agruparPorDepartamento', () => {
  const NOMBRES = new Map([['v', 'Ventas'], ['a', 'Administración']])
  const q = (id: string, departamento_id: string | null) => ({ id, departamento_id })

  it('junta a la gente del mismo departamento', () => {
    const g = agruparPorDepartamento([q('1', 'v'), q('2', 'v'), q('3', 'a')], NOMBRES)
    expect(g.map(x => [x.nombre, x.personas.length])).toEqual([
      ['Administración', 1], ['Ventas', 2],
    ])
  })

  it('ordena los departamentos por nombre, no por el orden de las filas', () => {
    const g = agruparPorDepartamento([q('1', 'v'), q('2', 'a')], NOMBRES)
    expect(g.map(x => x.nombre)).toEqual(['Administración', 'Ventas'])
  })

  it('el grupo sin departamento va AL FINAL, aunque alfabéticamente iría antes', () => {
    // "Sin departamento" empezaría con S y caería en medio. Va al final porque es la tarea
    // pendiente, no un departamento más.
    const g = agruparPorDepartamento([q('1', null), q('2', 'v')], NOMBRES)
    expect(g.map(x => x.nombre)).toEqual(['Ventas', 'Sin departamento'])
    expect(g.at(-1)!.departamentoId).toBeNull()
  })

  it('no inventa el grupo sin departamento cuando no hace falta', () => {
    const g = agruparPorDepartamento([q('1', 'v')], NOMBRES)
    expect(g).toHaveLength(1)
  })

  it('un departamento que el catálogo no conoce NO se mezcla con "sin departamento"', () => {
    // Son dos problemas distintos: uno es un dato faltante y el otro un catálogo desincronizado.
    // Mostrarlos igual haría invisible al segundo.
    const g = agruparPorDepartamento([q('1', 'fantasma'), q('2', null)], NOMBRES)
    expect(g.map(x => x.nombre)).toEqual(['Departamento desconocido', 'Sin departamento'])
    expect(g[0]!.departamentoId).toBe('fantasma')
  })

  it('no pierde ni duplica gente', () => {
    const personas = [q('1', 'v'), q('2', 'a'), q('3', null), q('4', 'v'), q('5', 'x')]
    const g = agruparPorDepartamento(personas, NOMBRES)
    const ids = g.flatMap(x => x.personas.map(p => p.id))
    expect(ids.sort()).toEqual(['1', '2', '3', '4', '5'])
  })

  it('con el padrón vacío devuelve vacío', () => {
    expect(agruparPorDepartamento([], NOMBRES)).toEqual([])
  })

  it('conserva el orden de las personas dentro de cada grupo', () => {
    // Quien llama ya las trajo ordenadas por nombre desde la consulta; reordenarlas acá sería
    // decidir dos veces lo mismo.
    const g = agruparPorDepartamento([q('b', 'v'), q('a', 'v')], NOMBRES)
    expect(g[0]!.personas.map(p => p.id)).toEqual(['b', 'a'])
  })
})
