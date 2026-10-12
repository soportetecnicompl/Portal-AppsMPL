import { describe, it, expect } from 'vitest'
import {
  armarEquipo, armarResultados, enps, promedio, respondentes, resumirPreguntas, tasaRespuesta,
  SIN_DEPARTAMENTO, SIN_SEDE, type ResultadoCorte, type ResultadosPulse,
} from './agregados'
import { UMBRAL_PULSE, type PreguntaDeRonda, type RespuestaPulse } from './tipos'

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
    expect(r[1]).toMatchObject({ visible: true })
    expect((r[1] as { distribucion: number[] }).distribucion).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1])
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

interface Celda { d: string | null; s: string | null; n: number }
const filasDe = (celdas: Celda[]) => celdas.flatMap(c => varias(c.n, { dep: c.d, sede: c.s }))
const claveD = (d: string | null) => d || SIN_DEPARTAMENTO
const claveS = (s: string | null) => (s ?? '').trim().toUpperCase() || SIN_SEDE

/** Park-Miller: determinista, y sin pasar de 2^53 en la multiplicación. */
function generador(semilla: number) {
  let s = semilla
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** Re-deriva la garantía desde la tabla de celdas: ninguna combinación visible aísla un grupo de 1 a 4. */
function verificarGarantia(celdas: Celda[], r: ResultadosPulse) {
  if (!r.total.visible) return
  const pares = celdas.filter(c => c.n > 0).map(c => ({ d: claveD(c.d), s: claveS(c.s), n: c.n }))
  const niveles = [
    { cortes: r.porDepartamento, de: (p: { d: string; s: string }) => p.d, otro: (p: { d: string; s: string }) => p.s },
    { cortes: r.porSede, de: (p: { d: string; s: string }) => p.s, otro: (p: { d: string; s: string }) => p.d },
  ]
  const [nd, ns] = niveles as [typeof niveles[0], typeof niveles[0]]
  for (const [A, B] of [[nd, ns], [ns, nd]] as const) {
    const tam = (cl: string, N: typeof A) => pares.filter(p => N.de(p) === cl).reduce((s, p) => s + p.n, 0)
    // Mismo nivel: lo oculto es nada, todo, o al menos dos cortes que suman el umbral.
    const ocultos = A.cortes.filter(c => !c.visible)
    const suma = ocultos.reduce((s, c) => s + tam(c.clave, A), 0)
    if (ocultos.length > 0 && ocultos.length < A.cortes.length) {
      expect(ocultos.length).toBeGreaterThanOrEqual(2)
      expect(suma).toBeGreaterThanOrEqual(UMBRAL_PULSE)
    }
    // Entre niveles: X visible menos cualquier suma de cortes visibles del otro nivel contenidos en X.
    for (const X of A.cortes.filter(c => c.visible)) {
      const tx = tam(X.clave, A)
      const dentro = B.cortes.filter(y => y.visible).filter(y => {
        const ps = pares.filter(p => B.de(p) === y.clave)
        return ps.length > 0 && ps.every(p => A.de(p) === X.clave)
      })
      let sumas = new Set<number>([0])
      for (const y of dentro) {
        const t = tam(y.clave, B)
        sumas = new Set([...sumas, ...[...sumas].map(v => v + t)])
      }
      for (const s of sumas) {
        const resto = tx - s
        expect(resto === 0 || resto >= UMBRAL_PULSE).toBe(true)
      }
    }
  }
}

describe('la resta entre niveles', () => {
  it('departamento con una sede visible dentro: la resta aislaría 2, se oculta el departamento', () => {
    const celdas: Celda[] = [
      { d: 'dA', s: 'SPS', n: 5 }, { d: 'dA', s: 'TGU', n: 2 }, { d: 'dB', s: 'TGU', n: 10 },
    ]
    const r = armar(filasDe(celdas))
    expect(r.total).toMatchObject({ visible: true, respuestas: 17 })
    for (const c of r.porDepartamento) esOculto(c)
    expect(r.porSede.map(c => [c.etiqueta, c.visible])).toEqual([['SPS', true], ['TGU', true]])
    verificarGarantia(celdas, r)
  })
  it('simétrico: una sede con un departamento visible dentro se oculta', () => {
    const celdas: Celda[] = [
      { d: 'dA', s: 'TGU', n: 5 }, { d: 'dB', s: 'TGU', n: 2 },
      { d: 'dB', s: 'SPS', n: 4 }, { d: 'dB', s: 'OS', n: 4 },
    ]
    const r = armar(filasDe(celdas))
    expect(r.porDepartamento.map(c => c.visible)).toEqual([true, true])
    for (const c of r.porSede) esOculto(c)
    verificarGarantia(celdas, r)
  })
  it('varios cortes dentro: X menos Y1 menos Y2 deja 1', () => {
    const celdas: Celda[] = [
      { d: 'dA', s: 'S1', n: 5 }, { d: 'dA', s: 'S2', n: 5 }, { d: 'dA', s: 'S3', n: 1 }, { d: 'dB', s: 'S3', n: 5 },
    ]
    const r = armar(filasDe(celdas))
    for (const c of r.porDepartamento) esOculto(c)
    expect(r.porSede.every(c => c.visible)).toBe(true)
    verificarGarantia(celdas, r)
  })
  it('los sin departamento y sin sede entran en la regla como cortes normales', () => {
    const celdas: Celda[] = [{ d: null, s: 'SPS', n: 5 }, { d: null, s: 'TGU', n: 2 }, { d: 'dB', s: 'TGU', n: 10 }]
    const r = armar(filasDe(celdas))
    for (const c of r.porDepartamento) esOculto(c)
    verificarGarantia(celdas, r)
  })
  it('propiedad: en tablas al azar la garantía se cumple y no depende del orden de las filas', () => {
    const azar = generador(12345)
    const deps = ['dA', 'dB', 'dC', '', null]
    const sedes = ['TGU', 'SPS', 'OS', '', null, ' tgu']
    for (let i = 0; i < 400; i++) {
      const celdas: Celda[] = []
      for (const d of deps) for (const s of sedes) {
        if (azar() < 0.45) celdas.push({ d, s, n: Math.floor(azar() * 10) })
      }
      const filas = filasDe(celdas)
      const r = armar(filas)
      verificarGarantia(celdas, r)
      const barajadas = [...filas]
      for (let k = barajadas.length - 1; k > 0; k--) {
        const j = Math.floor(azar() * (k + 1))
        ;[barajadas[k], barajadas[j]] = [barajadas[j]!, barajadas[k]!]
      }
      expect(JSON.stringify(armar(barajadas))).toBe(JSON.stringify(r))
    }
  })
})

describe('pregunta con menos de 5 respuestas dentro de un corte visible', () => {
  it('no lleva ninguna cifra', () => {
    const preguntas: PreguntaDeRonda[] = [
      ...PREGUNTAS, { ronda_id: 'r', orden: 5, texto: 'Opcional', tipo: 'escala' },
    ]
    const extra: RespuestaPulse[] = [1, 2].map(() => ({
      orden_pregunta: 5, tipo: 'escala', valor: 4, texto: null, departamento_id: 'dA', sede: null, jefe_id: null,
    }))
    const r = armarResultados({
      preguntas, respuestas: [...varias(7, { dep: 'dA' }), ...extra], nombresDepartamento: NOMBRES, elegibles: ELEGIBLES,
    })
    if (!r.total.visible) throw new Error('debía verse')
    expect(r.total.preguntas.find(p => p.orden === 5)).toEqual({ orden: 5, texto: 'Opcional', tipo: 'escala', visible: false })
    expect(r.total.preguntas.find(p => p.orden === 1)).toMatchObject({ visible: true, n: 7 })
  })
})

describe('comentarios con espacios y sede escrita distinto', () => {
  it('recorta, descarta los vacíos y guarda el texto recortado', () => {
    const r = armar([
      ...varias(5, {}), ...persona({}, 4, 9, '  hola  '), ...persona({}, 4, 9, '   '),
    ])
    expect(r.comentarios).toEqual([{ orden: 3, texto: '¿Qué cambiarías?', comentarios: ['hola'] }])
  })
  it('"tgu", " TGU" y "TGU" son la misma sede, con su padrón', () => {
    const r = armar([
      ...varias(2, { dep: 'dA', sede: 'tgu' }), ...varias(2, { dep: 'dA', sede: ' TGU' }), ...varias(2, { dep: 'dA', sede: 'TGU' }),
    ])
    expect(r.porSede).toEqual([expect.objectContaining({ clave: 'TGU', etiqueta: 'TGU', visible: true, respuestas: 6, elegibles: 15 })])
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
