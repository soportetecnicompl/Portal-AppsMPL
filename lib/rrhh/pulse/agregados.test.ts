import { describe, it, expect } from 'vitest'
import {
  CLAVE_OTROS, ETIQUETA_OTROS, armarEquipo, armarResultados, enps, equipoSeguro, promedio, respondentes,
  resumirPreguntas, tasaRespuesta, type ResultadoCorte,
} from './agregados'
import { CORTES_RESULTADO, UMBRAL_PULSE, type CorteResultados, type PreguntaDeRonda, type RespuestaPulse } from './tipos'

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
const armar = (respuestas: RespuestaPulse[], corte: CorteResultados = 'departamento') =>
  armarResultados({ preguntas: PREGUNTAS, respuestas, corte, nombresDepartamento: NOMBRES, elegibles: ELEGIBLES })

/** Un corte oculto no lleva NADA más que su nombre: ni cuántos, ni tasa, ni promedios. */
const esOculto = (c: ResultadoCorte) => {
  expect(c.visible).toBe(false)
  expect(Object.keys(c).sort()).toEqual(['clave', 'etiqueta', 'visible'])
}
/** Los grupos ocultos de un nivel van juntos, sin nombre y sin decir cuántos son. */
const OTROS = { clave: CLAVE_OTROS, etiqueta: ETIQUETA_OTROS, visible: false }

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
    for (const corte of CORTES_RESULTADO) {
      const r = armar(varias(4, { dep: 'dA', sede: 'TGU' }), corte)
      esOculto(r.total)
      expect(r.cortes).toEqual([OTROS])
      expect(r.comentarios).toEqual([])
      expect(JSON.stringify(r)).not.toMatch(/promedio|tasa|"respuestas"/)
    }
  })
  it('con 5 la ronda se muestra, con su tasa', () => {
    const r = armar(varias(5, { dep: 'dA', sede: 'TGU' }))
    expect(r.total).toMatchObject({ visible: true, respuestas: 5, elegibles: 20, tasa: 25 })
    expect(r.corte).toBe('departamento')
  })
  it('dos departamentos de 5 o más se ven los dos, con su nombre y su tasa', () => {
    const r = armar([...varias(6, { dep: 'dA' }), ...varias(5, { dep: 'dB' })])
    expect(r.cortes.map(c => [c.etiqueta, c.visible])).toEqual([['Operaciones', true], ['Ventas', true]])
    expect(r.cortes[0]).toMatchObject({ respuestas: 6, tasa: 60 })
  })
})

describe('armarResultados: la supresión complementaria', () => {
  it('si se ocultara solo Ventas (3), se despejaría restando: se ocultan los dos', () => {
    const r = armar([...varias(9, { dep: 'dA' }), ...varias(3, { dep: 'dB' })])
    expect(r.total).toMatchObject({ visible: true, respuestas: 12 })
    expect(r.cortes).toEqual([OTROS])
    expect(JSON.stringify(r.cortes)).not.toMatch(/Ventas|Operaciones/)
  })
  it('lo mismo por sede', () => {
    const r = armar([...varias(9, { dep: 'dA', sede: 'TGU' }), ...varias(3, { dep: 'dA', sede: 'SPS' })], 'sede')
    expect(r.cortes).toEqual([OTROS])
  })
  it('los ocultos van al final, en UNA entrada sin nombre, después de los visibles', () => {
    const r = armar([...varias(9, { dep: 'dA' }), ...varias(8, { dep: 'dB' }), ...varias(2, { dep: 'dC' }), ...varias(6, { dep: 'dD' })])
    expect(r.cortes.map(c => [c.clave, c.visible])).toEqual([['dA', true], ['dB', true], [CLAVE_OTROS, false]])
    expect(r.cortes.filter(c => !c.visible)).toEqual([OTROS])
  })
  it('que la única persona de un departamento chico responda o no, no cambia nada de la salida', () => {
    const base = [...varias(9, { dep: 'dA' }), ...varias(8, { dep: 'dC' }), ...varias(6, { dep: 'dD' })]
    // Con Ventas (1 persona) respondiendo, frente a la misma persona en otro grupo chico sin nombre.
    const conVentas = armar([...base, ...varias(1, { dep: 'dB' })])
    const sinVentas = armar([...base, ...varias(1, { dep: 'dE' })])
    expect(JSON.stringify(conVentas)).not.toContain('Ventas')
    expect(JSON.stringify(conVentas.cortes)).toBe(JSON.stringify(sinVentas.cortes))
  })
  it('sin ningún oculto no aparece la entrada de otros', () => {
    const r = armar([...varias(6, { dep: 'dA' }), ...varias(5, { dep: 'dB' })])
    expect(r.cortes.some(c => c.clave === CLAVE_OTROS)).toBe(false)
  })
  it('el ejemplo dA/dB: 7 y 10 se ven, porque ninguna resta aísla menos de 5', () => {
    const r = armar([...varias(7, { dep: 'dA', sede: 'SPS' }), ...varias(10, { dep: 'dB', sede: 'TGU' })])
    expect(r.cortes.map(c => c.visible)).toEqual([true, true])
  })
  it('quien no tiene departamento cae en "Sin departamento"', () => {
    const r = armar(varias(5, { dep: null }))
    expect(r.cortes).toEqual([expect.objectContaining({ etiqueta: 'Sin departamento', visible: true })])
  })
})

describe('un solo nivel por ronda', () => {
  it.each(CORTES_RESULTADO)('con corte "%s" no sale información del otro nivel', corte => {
    const r = armar([
      ...varias(6, { dep: 'dA', sede: 'TGU' }), ...varias(7, { dep: 'dB', sede: 'SPS' }), ...persona({ dep: 'dB', sede: 'SPS' }, 4, 9, 'hola'),
    ], corte)
    expect(r.corte).toBe(corte)
    expect(Object.keys(r).sort()).toEqual(['comentarios', 'corte', 'cortes', 'total'])
    const json = JSON.stringify(r)
    const propio = corte === 'departamento' ? ['Operaciones', 'Ventas'] : ['TGU', 'SPS']
    const ajeno = corte === 'departamento' ? ['TGU', 'SPS', 'Sin sede', 'sede'] : ['Operaciones', 'Ventas', 'dA', 'dB', 'epartamento']
    for (const t of propio) expect(json).toContain(t)
    for (const t of ajeno) expect(json).not.toContain(t)
  })
})

describe('sin departamento ni sede: su propio corte dentro del mismo nivel', () => {
  const filas = () => [
    ...varias(3, { dep: null, sede: null }), ...varias(2, { dep: '', sede: '' }),
    ...varias(6, { dep: 'dA', sede: 'TGU' }),
  ]
  it('null y cadena vacía forman UN corte "Sin departamento"', () => {
    expect(armar(filas()).cortes.map(c => [c.clave, c.etiqueta, c.visible]))
      .toEqual([['dA', 'Operaciones', true], ['sin-departamento', 'Sin departamento', true]])
  })
  it('null y cadena vacía forman UN corte "Sin sede"', () => {
    const r = armar(filas(), 'sede')
    expect(r.cortes.map(c => [c.clave, c.etiqueta, c.visible])).toEqual([['sin-sede', 'Sin sede', true], ['TGU', 'TGU', true]])
    expect(r.cortes[0]).toMatchObject({ respuestas: 5 })
  })
  it('si "sin departamento" es chico se oculta con su vecino: restar el total no lo aísla', () => {
    const r = armar([...varias(2, { dep: '' }), ...varias(9, { dep: 'dA' })])
    expect(r.total).toMatchObject({ visible: true, respuestas: 11 })
    expect(r.cortes).toEqual([OTROS])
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

/** Park-Miller: determinista, y sin pasar de 2^53 en la multiplicación. */
function generador(semilla: number) {
  let s = semilla
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

describe('propiedad: la garantía de un solo nivel', () => {
  it('en tablas al azar, con total más lo visible no se aísla un grupo menor al umbral, y no depende del orden', () => {
    const azar = generador(12345)
    const deps = ['dA', 'dB', 'dC', 'dD', '', null]
    const sedes = ['TGU', 'SPS', 'OS', 'CHL', '', null, ' tgu']
    for (let i = 0; i < 400; i++) {
      const celdas: Celda[] = []
      for (const d of deps) for (const s of sedes) {
        if (azar() < 0.3) celdas.push({ d, s, n: Math.floor(azar() * 10) })
      }
      const filas = filasDe(celdas)
      for (const corte of CORTES_RESULTADO) {
        const r = armar(filas, corte)
        if (r.total.visible) {
          const total = r.total.respuestas
          const visibles = r.cortes.filter(c => c.visible)
          for (const c of visibles) if (c.visible) expect(c.respuestas).toBeGreaterThanOrEqual(UMBRAL_PULSE)
          // Los ocultos: a lo sumo UNA entrada, sin nombre, la última.
          const ocultos = r.cortes.filter(c => !c.visible)
          expect(ocultos.length).toBeLessThanOrEqual(1)
          for (const c of ocultos) expect(c).toEqual(OTROS)
          if (ocultos.length > 0) expect(r.cortes[r.cortes.length - 1]).toEqual(OTROS)
          const suma = visibles.reduce((s, c) => s + (c.visible ? c.respuestas : 0), 0)
          const resto = total - suma
          // Lo que no está en ningún visible (total menos visibles) es 0 o alcanza el umbral.
          expect(resto === 0 || resto >= UMBRAL_PULSE).toBe(true)
          expect(resto === 0).toBe(ocultos.length === 0)
        } else {
          expect(r.cortes.every(c => !c.visible)).toBe(true)
          expect(r.cortes.length).toBeLessThanOrEqual(1)
        }
        const barajadas = [...filas]
        for (let k = barajadas.length - 1; k > 0; k--) {
          const j = Math.floor(azar() * (k + 1))
          ;[barajadas[k], barajadas[j]] = [barajadas[j]!, barajadas[k]!]
        }
        expect(JSON.stringify(armar(barajadas, corte))).toBe(JSON.stringify(r))
      }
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
      preguntas, corte: 'departamento', respuestas: [...varias(7, { dep: 'dA' }), ...extra], nombresDepartamento: NOMBRES, elegibles: ELEGIBLES,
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
    ], 'sede')
    expect(r.cortes).toEqual([expect.objectContaining({ clave: 'TGU', etiqueta: 'TGU', visible: true, respuestas: 6, elegibles: 15 })])
  })
})

/** El equipo de 'J' dentro de todas las respuestas de la ronda, como lo arma el servidor. */
const equipoDe = (todas: RespuestaPulse[], corte: CorteResultados = 'departamento', elegibles = 8) =>
  armarEquipo({ preguntas: PREGUNTAS, respuestas: todas.filter(r => r.jefe_id === 'J'), todas, corte, elegibles })

describe('armarEquipo', () => {
  it('el equipo de una jefatura con 4 respuestas no muestra nada', () => {
    const r = equipoDe(varias(4, { jefe: 'J' }))
    esOculto(r.equipo)
    expect(r.comentarios).toEqual([])
  })
  it('con 5 se muestra, con su tasa sobre el equipo', () => {
    const r = equipoDe(varias(5, { jefe: 'J' }))
    expect(r.equipo).toMatchObject({ visible: true, etiqueta: 'Tu equipo', respuestas: 5, tasa: 63 })
  })
})

describe('equipoSeguro: el equipo no se resta de lo que ve RRHH', () => {
  it('Ventas 9 visible para RRHH y un equipo de 7 dentro de Ventas: los 2 de afuera se despejarían; se oculta', () => {
    const todas = [
      ...varias(9, { dep: 'dA', jefe: 'otro' }),
      ...varias(6, { dep: 'dB', jefe: 'J' }, 5, 10), ...persona({ dep: 'dB', jefe: 'J' }, 5, 10, 'del equipo'),
      ...persona({ dep: 'dB', jefe: 'jefe-de-J' }, 1, 0, 'la jefa'), ...persona({ dep: 'dB', jefe: 'otro' }, 1, 0, 'asistente'),
    ]
    // RRHH ve Ventas con 9: 7 del equipo y 2 de afuera.
    expect(armar(todas).cortes.find(c => c.clave === 'dB')).toMatchObject({ visible: true, respuestas: 9 })
    expect(equipoSeguro({ preguntas: PREGUNTAS, equipo: todas.filter(r => r.jefe_id === 'J'), todas, corte: 'departamento' })).toBe(false)
    const r = equipoDe(todas)
    esOculto(r.equipo)
    expect(r.comentarios).toEqual([])
  })
  it('el mismo equipo con 5 o más de afuera en Ventas sí se ve', () => {
    const todas = [...varias(9, { dep: 'dA', jefe: 'otro' }), ...varias(6, { dep: 'dB', jefe: 'J' }), ...varias(5, { dep: 'dB', jefe: 'otro' })]
    expect(equipoDe(todas).equipo).toMatchObject({ visible: true, respuestas: 6 })
  })
  it('un equipo repartido en dos departamentos: basta que en uno queden 1 a 4 afuera para ocultarlo', () => {
    const seguro = [...varias(3, { dep: 'dA', jefe: 'J' }), ...varias(7, { dep: 'dA' }), ...varias(3, { dep: 'dB', jefe: 'J' }), ...varias(7, { dep: 'dB' })]
    expect(equipoDe(seguro).equipo).toMatchObject({ visible: true, respuestas: 6 })
    const inseguro = [...varias(3, { dep: 'dA', jefe: 'J' }), ...varias(7, { dep: 'dA' }), ...varias(3, { dep: 'dB', jefe: 'J' }), ...varias(2, { dep: 'dB' })]
    expect(armar(inseguro).cortes.find(c => c.clave === 'dB')).toMatchObject({ visible: true })
    esOculto(equipoDe(inseguro).equipo)
  })
  it('el total también cuenta: 1 a 4 personas fuera del equipo en toda la ronda lo ocultan', () => {
    const todas = [...varias(6, { jefe: 'J' }), ...varias(3, { jefe: 'otro' })]
    esOculto(equipoDe(todas).equipo)
  })
  it('los grupos ocultos para RRHH cuentan juntos: total menos visibles también se puede restar', () => {
    // dC (2) y dD (6) quedan ocultos; su suma (8) se deduce. El equipo es 6 de dD: afuera quedan 2.
    const todas = [...varias(9, { dep: 'dA' }), ...varias(8, { dep: 'dB' }), ...varias(2, { dep: 'dC' }), ...varias(6, { dep: 'dD', jefe: 'J' })]
    expect(armar(todas).cortes.map(c => c.clave)).toEqual(['dA', 'dB', CLAVE_OTROS])
    esOculto(equipoDe(todas).equipo)
  })
  it('si todas las respuestas son del equipo (afuera 0), se ve', () => {
    for (const corte of CORTES_RESULTADO) {
      expect(equipoDe(varias(8, { dep: 'dA', sede: 'TGU', jefe: 'J' }), corte).equipo).toMatchObject({ visible: true, respuestas: 8 })
    }
  })
  it('si el total de la ronda no se ve para RRHH, no hay nada que restar', () => {
    expect(equipoSeguro({ preguntas: PREGUNTAS, equipo: [], todas: varias(3, {}), corte: 'departamento' })).toBe(true)
  })
  it('se decide por el corte de la ronda', () => {
    // Por sede: TGU 9 con 6 del equipo → 3 afuera. Por departamento todos en dA (15, 9 afuera).
    const todas = [...varias(6, { dep: 'dA', sede: 'TGU', jefe: 'J' }), ...varias(3, { dep: 'dA', sede: 'TGU' }), ...varias(6, { dep: 'dA', sede: 'SPS' })]
    esOculto(equipoDe(todas, 'sede').equipo)
    expect(equipoDe(todas, 'departamento').equipo).toMatchObject({ visible: true })
  })

  it('propiedad: si el equipo se ve, ningún corte visible, ni el total, ni los otros deja afuera 1 a 4; y no depende del orden', () => {
    const azar = generador(424242)
    const deps = ['dA', 'dB', 'dC', '', null]
    const sedes = ['TGU', 'SPS', 'OS', null, ' tgu']
    const jefes = ['J', 'J', 'K', null]
    let vistos = 0
    let ocultados = 0
    for (let i = 0; i < 500; i++) {
      const todas: RespuestaPulse[] = []
      for (const d of deps) for (const s of sedes) for (const j of jefes) {
        if (azar() < 0.15) todas.push(...varias(Math.floor(azar() * 7), { dep: d, sede: s, jefe: j }))
      }
      for (const corte of CORTES_RESULTADO) {
        const equipo = todas.filter(r => r.jefe_id === 'J')
        const r = equipoDe(todas, corte)
        const barajar = <T>(xs: T[]) => {
          const ys = [...xs]
          for (let k = ys.length - 1; k > 0; k--) {
            const j = Math.floor(azar() * (k + 1))
            ;[ys[k], ys[j]] = [ys[j]!, ys[k]!]
          }
          return ys
        }
        const otraVez = armarEquipo({ preguntas: PREGUNTAS, respuestas: barajar(equipo), todas: barajar(todas), corte, elegibles: 8 })
        expect(JSON.stringify(otraVez)).toBe(JSON.stringify(r))
        if (!r.equipo.visible) { ocultados++; continue }
        vistos++
        expect(r.equipo.respuestas).toBeGreaterThanOrEqual(UMBRAL_PULSE)
        // Se re-deriva desde lo que RRHH ve, con un agrupado propio.
        const rrhh = armar(todas, corte)
        if (!rrhh.total.visible) continue
        const clave = (x: RespuestaPulse) => corte === 'departamento'
          ? (x.departamento_id || 'sin-departamento')
          : ((x.sede ?? '').trim().toUpperCase() || 'sin-sede')
        const personas = (xs: RespuestaPulse[]) => xs.filter(x => x.orden_pregunta === 1).length
        const afuera = (n: number, delEquipo: number) => n - delEquipo
        const seguro = (n: number) => n === 0 || n >= UMBRAL_PULSE
        expect(seguro(afuera(rrhh.total.respuestas, personas(equipo)))).toBe(true)
        const visibles = rrhh.cortes.filter((c): c is Extract<ResultadoCorte, { visible: true }> => c.visible)
        for (const c of visibles) {
          expect(seguro(afuera(c.respuestas, personas(equipo.filter(x => clave(x) === c.clave))))).toBe(true)
        }
        const claves = new Set(visibles.map(c => c.clave))
        const nOtros = rrhh.total.respuestas - visibles.reduce((s, c) => s + c.respuestas, 0)
        expect(seguro(afuera(nOtros, personas(equipo.filter(x => !claves.has(clave(x))))))).toBe(true)
      }
    }
    // La propiedad no es vacía: hubo de los dos casos.
    expect(vistos).toBeGreaterThan(20)
    expect(ocultados).toBeGreaterThan(20)
  })
})
