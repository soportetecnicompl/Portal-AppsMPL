import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { agrupar, buscar, contacto, normalizar, type DirectorioPersona } from './directorio'

const p = (
  id: string,
  extra: Partial<DirectorioPersona> = {},
): DirectorioPersona => ({
  // 'Ejecutivo' y no 'Analista': la búsqueda es por SUBCADENA, así que un puesto con "ana"
  // adentro hacía que 'ana' encontrara a todo el mundo y dos pruebas de abajo pasaran por la
  // razón equivocada.
  id, nombre: `Persona ${id}`, puesto: 'Ejecutivo', departamento: 'Ventas', sede: 'Tegucigalpa',
  email: `${id}@mpl.hn`, telefono: '', extension: '', soyYo: false, ...extra,
})

describe('normalizar', () => {
  it('quita acentos, mayúsculas y espacios de los bordes', () => {
    expect(normalizar('  NÚÑEZ Peña ')).toBe('nunez pena')
  })

  it('deja intacto lo que ya está normalizado', () => {
    expect(normalizar('ana')).toBe('ana')
  })
})

describe('buscar', () => {
  const gente = [
    p('a', { nombre: 'Ana Núñez', departamento: 'Ventas', sede: 'Tegucigalpa' }),
    p('b', { nombre: 'Beto Pérez', departamento: 'Contabilidad', sede: 'San Pedro Sula' }),
    p('c', { nombre: 'Carla Díaz', departamento: 'Ventas', sede: 'San Pedro Sula', puesto: 'Gerente' }),
  ]

  it('sin texto devuelve todo', () => {
    expect(buscar(gente, '')).toHaveLength(3)
    expect(buscar(gente, '   ')).toHaveLength(3)
  })

  it('encuentra por nombre sin acentos', () => {
    expect(buscar(gente, 'nunez').map(x => x.id)).toEqual(['a'])
    expect(buscar(gente, 'diaz').map(x => x.id)).toEqual(['c'])
  })

  it('encuentra por departamento, sede o puesto', () => {
    expect(buscar(gente, 'contabilidad').map(x => x.id)).toEqual(['b'])
    expect(buscar(gente, 'gerente').map(x => x.id)).toEqual(['c'])
  })

  it('cada palabra puede caer en un campo DISTINTO', () => {
    // "el de contabilidad de San Pedro". Con una sola cadena esta búsqueda no daría nada.
    expect(buscar(gente, 'beto contabilidad').map(x => x.id)).toEqual(['b'])
    expect(buscar(gente, 'ventas san pedro').map(x => x.id)).toEqual(['c'])
  })

  it('exige TODAS las palabras: no es un "o"', () => {
    expect(buscar(gente, 'ana contabilidad')).toHaveLength(0)
  })

  it('busca por SUBCADENA, no por palabra completa', () => {
    // Escribiendo "ven" aparece Ventas, que es lo que se espera de un buscador que filtra mientras
    // se escribe. El efecto secundario es que un fragmento corto encuentra de más: 'ana'
    // encontraría a un "Analista". Se deja así a propósito y se fija acá para que el día que
    // alguien lo cambie a palabra completa sea una decisión y no un accidente.
    expect(buscar(gente, 'ven').map(x => x.id).sort()).toEqual(['a', 'c'])
  })

  it('no distingue mayúsculas', () => {
    expect(buscar(gente, 'ANA').map(x => x.id)).toEqual(['a'])
  })

  it('busca también en el correo', () => {
    expect(buscar(gente, 'b@mpl').map(x => x.id)).toEqual(['b'])
  })

  it('devuelve una copia: filtrar no altera la lista original', () => {
    const r = buscar(gente, '')
    r.pop()
    expect(gente).toHaveLength(3)
  })

  it('con la lista vacía no rompe', () => {
    expect(buscar([], 'ana')).toEqual([])
  })
})

describe('agrupar', () => {
  const gente = [
    p('a', { departamento: 'Ventas', sede: 'Tegucigalpa' }),
    p('b', { departamento: 'Contabilidad', sede: 'San Pedro Sula' }),
    p('c', { departamento: '', sede: 'Tegucigalpa' }),
    p('d', { departamento: 'Ventas', sede: '  ' }),
  ]

  it('agrupa por departamento, alfabético', () => {
    const g = agrupar(gente, 'departamento')
    expect(g.map(x => x.nombre)).toEqual(['Contabilidad', 'Ventas', 'Sin departamento'])
  })

  it('agrupa por sede', () => {
    const g = agrupar(gente, 'sede')
    expect(g.map(x => x.nombre)).toEqual(['San Pedro Sula', 'Tegucigalpa', 'Sin sede'])
  })

  it('el grupo sin dato va AL FINAL, aunque alfabéticamente iría antes', () => {
    // Es la tarea pendiente que catálogos ya reporta; verla acá la hace evidente.
    expect(agrupar(gente, 'departamento').at(-1)!.nombre).toBe('Sin departamento')
  })

  it('un valor con sólo espacios cuenta como sin dato', () => {
    const g = agrupar(gente, 'sede')
    expect(g.find(x => x.nombre === 'Sin sede')!.personas.map(x => x.id)).toEqual(['d'])
  })

  it('no inventa el grupo sin dato cuando no hace falta', () => {
    const g = agrupar([p('a')], 'departamento')
    expect(g).toHaveLength(1)
  })

  it('no pierde ni duplica gente', () => {
    const ids = agrupar(gente, 'departamento').flatMap(g => g.personas.map(x => x.id))
    expect(ids.sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('con la lista vacía devuelve vacío', () => {
    expect(agrupar([], 'sede')).toEqual([])
  })
})

describe('contacto', () => {
  it('junta teléfono y extensión', () => {
    expect(contacto(p('a', { telefono: '2234-5678', extension: '101' })))
      .toBe('2234-5678 · ext. 101')
  })

  it('con sólo teléfono no deja la extensión colgada', () => {
    expect(contacto(p('a', { telefono: '2234-5678' }))).toBe('2234-5678')
  })

  it('con sólo extensión la muestra sola', () => {
    expect(contacto(p('a', { extension: '101' }))).toBe('ext. 101')
  })

  it('sin nada devuelve null, no una cadena vacía', () => {
    // Quien llama decide si pinta la línea; un '' obligaría a comprobar el largo en la pantalla.
    expect(contacto(p('a'))).toBeNull()
    expect(contacto(p('a', { telefono: '  ', extension: ' ' }))).toBeNull()
  })
})

// ── La barrera del directorio son las COLUMNAS ─────────────────────────────────

describe('lo que el directorio NO publica', () => {
  const bruto = readFileSync('lib/rrhh/directorio.ts', 'utf8')
  // Sin comentarios: el propio comentario del tipo dice "el puesto, no el salario", y buscar la
  // palabra en el archivo entero daba un falso positivo. Es el mismo tropiezo que ya tuvieron el
  // test de `is_super_admin` y el de la migración de comentarios — medir el código, no la prosa.
  const fuente = bruto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('el tipo no tiene ningún campo confidencial', () => {
    // El directorio cruza el alcance a propósito; lo que lo hace seguro es la lista de campos.
    const tipo = fuente.slice(
      fuente.indexOf('export interface DirectorioPersona'),
      fuente.indexOf('export function normalizar'),
    )
    for (const prohibido of [
      'salario', 'identidad', 'rtn', 'ihss', 'rap', 'cuenta', 'banco',
      'fecha_nacimiento', 'telefono_personal', 'estado_civil',
    ]) {
      expect(tipo.toLowerCase()).not.toContain(prohibido)
    }
  })

  it('el módulo puro no importa nada del expediente ni de compensación', () => {
    expect(fuente).not.toMatch(/from '\.\/(expediente|compensacion|detalle)'/)
  })
})
