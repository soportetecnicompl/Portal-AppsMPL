import { describe, it, expect } from 'vitest'
import {
  armarEquipo, armarResultados, enps, promedio, respondentes, resumirPreguntas, tasaRespuesta,
  type ResultadoCorte,
} from './agregados'
import type { PreguntaDeRonda, RespuestaPulse } from './tipos'

const PREGUNTAS: PreguntaDeRonda[] = [
  { ronda_id: 'r', orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
  { ronda_id: 'r', orden: 2, texto: '¿Recomendarías MPL?', tipo: 'enps' },
  { ronda_id: 'r', orden: 3, texto: '¿Qué cambiarías?', tipo: 'abierta' },
  { ronda_id: 'r', orden: 4, texto: 'Quiero que RRHH me contacte', tipo: 'contacto' },
]

interface Grupo { dep?: string | null; sede?: string | null; jefe?: string | null }

/** Las filas que deja UNA persona: escala, eNPS y, si escribió, su comentario. */
function persona(g: Grupo, escala: number, nps: number, comentario?: string): RespuestaPulse[] {
  const grupo = { departamento_id: g.dep ?? null, sede: g.sede ?? null, jefe_id: g.jefe ?? null }
  const filas: RespuestaPulse[] = [
    { orden_pregunta: 1, tipo: 'escala', valor: escala, texto: null, ...grupo },
    { orden_pregunta: 2, tipo: 'enps', valor: nps, texto: null, ...grupo },
  ]
  if (comentario) filas.push({ orden_pregunta: 3, tipo: 'abierta', valor: null, texto: comentario, ...grupo })
  return filas
}
const varias = (n: number, g: Grupo, escala = 4, nps = 9) =>
  Array.from({ length: n }, () => persona(g, escala, nps)).flat()

const ELEGIBLES = {
  total: 20,
  porDepartamento: new Map([['dA', 10], ['dB', 10]]),
  porSede: new Map([['TGU', 15], ['SPS', 5]]),
}
const NOMBRES = new Map([['dA', 'Operaciones'], ['dB', 'Ventas']])
const armar = (respuestas: RespuestaPulse[]) =>
  armarResultados({ preguntas: PREGUNTAS, respuestas, nombresDepartamento: NOMBRES, elegibles: ELEGIBLES })

/** Un corte oculto no lleva NADA más que su nombre: ni cuántos, ni tasa, ni promedios. */
const esOculto = (c: ResultadoCorte) => {
  expect(c.visible).toBe(false)
  expect(Object.keys(c).sort()).toEqual(['clave', 'etiqueta', 'visible'])
}

describe('cuentas básicas', () => {
  it('cuenta personas, no filas', () => {
    expect(respondentes(PREGUNTAS, persona({}, 4, 9, 'hola'))).toBe(1)
    expect(respondentes(PREGUNTAS, varias(3, {}))).toBe(3)
  })
  it('promedio con un decimal', () => {
    expect(promedio([4, 5, 3])).toBe(4)
    expect(promedio([4, 5])).toBe(4.5)
    expect(promedio([1, 2, 2])).toBe(1.7)
    expect(promedio([])).toBe(0)
  })
  it('eNPS: promotores (9-10) menos detractores (0-6), en puntos', () => {
    expect(enps([10, 9, 8, 7, 6, 0])).toEqual({ promotores: 2, pasivos: 2, detractores: 2, valor: 0 })
    expect(enps([10, 10, 10, 9, 6])).toEqual({ promotores: 4, pasivos: 0, detractores: 1, valor: 60 })
    expect(enps([])).toEqual({ promotores: 0, pasivos: 0, detractores: 0, valor: 0 })
  })
  it('tasa de respuesta en porcentaje entero, topada en 100, y nula sin padrón', () => {
    expect(tasaRespuesta(5, 10)).toBe(50)
    expect(tasaRespuesta(2, 3)).toBe(67)
    expect(tasaRespuesta(11, 10)).toBe(100)
    expect(tasaRespuesta(5, null)).toBeNull()
    expect(tasaRespuesta(5, 0)).toBeNull()
  })
})

describe('resumirPreguntas', () => {
  it('promedio y distribución de la escala, eNPS de la de 0 a 10; ni el comentario ni el contacto', () => {
    const r = resumirPreguntas(PREGUNTAS, [
      ...persona({}, 5, 10), ...persona({}, 4, 9), ...persona({}, 3, 6), ...persona({}, 4, 8), ...persona({}, 4, 0),
    ])
    expect(r.map(p => p.orden)).toEqual([1, 2])
    expect(r[0]).toMatchObject({ tipo: 'escala', n: 5, promedio: 4, distribucion: [0, 0, 1, 3, 1], enps: null })
    expect(r[1]).toMatchObject({ tipo: 'enps', n: 5, enps: { promotores: 2, pasivos: 1, detractores: 2, valor: 0 } })
    expect(r[1]!.distribucion).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1])
  })
})

describe('armarResultados: el umbral', () => {
  it('con 4 respuestas no hay ni una cifra en ningún lado', () => {
    const r = armar(varias(4, { dep: 'dA', sede: 'TGU' }))
    esOculto(r.total)
    for (const c of [...r.porDepartamento, ...r.porSede]) esOculto(c)
    expect(r.comentarios).toEqual([])
    expect(JSON.stringify(r)).not.toMatch(/promedio|tasa|"respuestas"/)
  })
  it('con 5 la ronda se muestra, con su tasa', () => {
    const r = armar(varias(5, { dep: 'dA', sede: 'TGU' }))
    expect(r.total).toMatchObject({ visible: true, respuestas: 5, elegibles: 20, tasa: 25 })
  })
  it('dos departamentos de 5 o más se ven los dos, con su nombre y su tasa', () => {
    const r = armar([...varias(6, { dep: 'dA' }), ...varias(5, { dep: 'dB' })])
    expect(r.porDepartamento.map(c => [c.etiqueta, c.visible])).toEqual([['Operaciones', true], ['Ventas', true]])
    expect(r.porDepartamento[0]).toMatchObject({ respuestas: 6, tasa: 60 })
  })
})

describe('armarResultados: la supresión complementaria', () => {
  it('supresión complementaria en departamentos: si se ocultara solo Ventas (3), se despejaría restando', () => {
    const r = armar([...varias(9, { dep: 'dA' }), ...varias(3, { dep: 'dB' })])
    expect(r.total).toMatchObject({ visible: true, respuestas: 12 })
    for (const c of r.porDepartamento) esOculto(c)
  })
  it('lo mismo por sede, cada nivel por su cuenta', () => {
    const r = armar([...varias(9, { dep: 'dA', sede: 'TGU' }), ...varias(3, { dep: 'dA', sede: 'SPS' })])
    expect(r.porDepartamento.map(c => c.visible)).toEqual([true])
    expect(r.porSede.map(c => c.etiqueta)).toEqual(['SPS', 'TGU'])
    for (const c of r.porSede) esOculto(c)
  })
  it('quien no tiene departamento cae en "Sin departamento"', () => {
    const r = armar(varias(5, { dep: null }))
    expect(r.porDepartamento).toEqual([expect.objectContaining({ etiqueta: 'Sin departamento', visible: true })])
  })
})

describe('sin departamento ni sede: su propio corte dentro del mismo nivel', () => {
  it('null y cadena vacía forman UN corte "Sin departamento" y "Sin sede"', () => {
    const r = armar([
      ...varias(3, { dep: null, sede: null }), ...varias(2, { dep: '', sede: '' }),
      ...varias(6, { dep: 'dA', sede: 'TGU' }),
    ])
    expect(r.porDepartamento.map(c => [c.clave, c.etiqueta, c.visible]))
      .toEqual([['dA', 'Operaciones', true], ['sin-departamento', 'Sin departamento', true]])
    expect(r.porSede.map(c => [c.clave, c.etiqueta, c.visible]))
      .toEqual([['sin-sede', 'Sin sede', true], ['TGU', 'TGU', true]])
    expect(r.porDepartamento[1]).toMatchObject({ respuestas: 5 })
  })
  it('si "sin departamento" es chico se oculta con su vecino: restar el total no lo aísla', () => {
    const r = armar([...varias(2, { dep: '' }), ...varias(9, { dep: 'dA' })])
    expect(r.total).toMatchObject({ visible: true, respuestas: 11 })
    for (const c of r.porDepartamento) esOculto(c)
  })
  it('no hay cruce departamento por sede', () => {
    const r = armar(varias(6, { dep: 'dA', sede: 'TGU' }))
    expect(Object.keys(r).sort()).toEqual(['comentarios', 'porDepartamento', 'porSede', 'total'])
  })
})

describe('n por pregunta', () => {
  it('n cuenta las respuestas a esa pregunta, no a la ronda', () => {
    const filas = [...varias(5, { dep: 'dA' }), { orden_pregunta: 2, tipo: 'enps' as const, valor: null, texto: null, departamento_id: 'dA', sede: null, jefe_id: null }]
    const r = armar(filas)
    const corte = r.total
    if (!corte.visible) throw new Error('debía verse')
    expect(corte.respuestas).toBe(5)
    expect(corte.preguntas[1]).toMatchObject({ orden: 2, n: 5 })
  })
})

describe('comentarios', () => {
  it('sin nombre, sin grupo y en orden alfabético, nunca en orden de llegada', () => {
    const r = armar([
      ...persona({ dep: 'dA' }, 4, 9, 'zeta'),
      ...persona({ dep: 'dA' }, 4, 9, 'alfa'),
      ...persona({ dep: 'dB' }, 4, 9, 'Mejorar el café'),
      ...varias(2, { dep: 'dB' }),
    ])
    expect(r.comentarios).toEqual([
      { orden: 3, texto: '¿Qué cambiarías?', comentarios: ['alfa', 'Mejorar el café', 'zeta'] },
    ])
    expect(Object.keys(r.comentarios[0]!).sort()).toEqual(['comentarios', 'orden', 'texto'])
  })
  it('la pregunta de contacto nunca aparece en los resultados', () => {
    expect(JSON.stringify(armar(varias(6, {})))).not.toContain('Quiero que RRHH me contacte')
  })
})

describe('armarEquipo', () => {
  it('el equipo de una jefatura con 4 respuestas no muestra nada', () => {
    const r = armarEquipo({ preguntas: PREGUNTAS, respuestas: varias(4, { jefe: 'j' }), elegibles: 8 })
    esOculto(r.equipo)
    expect(r.comentarios).toEqual([])
  })
  it('con 5 se muestra, con su tasa sobre el equipo', () => {
    const r = armarEquipo({ preguntas: PREGUNTAS, respuestas: varias(5, { jefe: 'j' }), elegibles: 8 })
    expect(r.equipo).toMatchObject({ visible: true, etiqueta: 'Tu equipo', respuestas: 5, tasa: 63 })
  })
})
