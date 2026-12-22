import { describe, expect, it } from 'vitest'
import type { PreguntaDelCuestionario } from './respuestas'
import {
  AVISO_POCAS_RESPUESTAS,
  MINIMO_RESPUESTAS,
  agregarResultadosLider,
  type RespuestaAnonima,
  type ResultadoLider,
} from './resultados-lider'

function pregunta(p: Partial<PreguntaDelCuestionario> & { id: string }): PreguntaDelCuestionario {
  return {
    seccion: 'Comunicación',
    seccionOrden: 1,
    orden: 1,
    texto: `Texto ${p.id}`,
    tipo: 'niveles',
    niveles: ['Nunca', 'A veces', 'Casi siempre', 'Siempre'],
    obligatoria: true,
    permiteSinInfo: true,
    ...p,
  }
}

function r(preguntaId: string, valor: number | null, extra: Partial<RespuestaAnonima> = {}): RespuestaAnonima {
  return { preguntaId, valor, sinInfo: false, comentario: '', ...extra }
}

function suficiente(res: ResultadoLider) {
  if (!res.suficiente) throw new Error('se esperaba resultado suficiente')
  return res
}

const sinMezclar = (xs: string[]) => xs

describe('agregarResultadosLider', () => {
  it('con menos de 3 enviadas devuelve solo el aviso y no lee las respuestas', () => {
    const trampa = new Proxy([] as RespuestaAnonima[], {
      get() {
        throw new Error('no se debe leer')
      },
      has() {
        throw new Error('no se debe leer')
      },
      ownKeys() {
        throw new Error('no se debe leer')
      },
    })
    const res = agregarResultadosLider([pregunta({ id: 'p1' })], trampa, MINIMO_RESPUESTAS - 1)
    expect(res).toEqual({ suficiente: false, mensaje: AVISO_POCAS_RESPUESTAS })
    expect(AVISO_POCAS_RESPUESTAS).toBe('Aún no hay suficientes respuestas para proteger el anonimato')
  })

  it('con exactamente 3 enviadas calcula promedio, cantidad y distribución por nivel', () => {
    const res = suficiente(
      agregarResultadosLider(
        [pregunta({ id: 'p1' })],
        [r('p1', 1), r('p1', 3), r('p1', 4)],
        3,
        sinMezclar,
      ),
    )
    expect(res.respondieron).toBe(3)
    const p = res.secciones[0].preguntas[0]
    expect(p.promedio).toBe(2.7)
    expect(p.respondieron).toBe(3)
    expect(p.distribucion).toEqual([
      { valor: 1, etiqueta: 'Nunca', cantidad: 1 },
      { valor: 2, etiqueta: 'A veces', cantidad: 0 },
      { valor: 3, etiqueta: 'Casi siempre', cantidad: 1 },
      { valor: 4, etiqueta: 'Siempre', cantidad: 1 },
    ])
    expect(p.texto).toBe('Texto p1')
    expect(p.seccion).toBe('Comunicación')
  })

  it('una pregunta con solo 2 valores numéricos no muestra promedio ni distribución y las demás sí', () => {
    const res = suficiente(
      agregarResultadosLider(
        [pregunta({ id: 'p1' }), pregunta({ id: 'p2', orden: 2 })],
        [
          r('p1', 2),
          r('p1', 3),
          r('p1', null, { sinInfo: true }),
          r('p2', 4),
          r('p2', 4),
          r('p2', 2),
        ],
        3,
        sinMezclar,
      ),
    )
    const [p1, p2] = res.secciones[0].preguntas
    expect(p1.promedio).toBeNull()
    expect(p1.respondieron).toBeNull()
    expect(p1.distribucion).toBeNull()
    expect(p2.promedio).toBe(3.3)
    expect(p2.respondieron).toBe(3)
    expect(p2.distribucion).not.toBeNull()
  })

  it('sin información no entra al promedio ni a la cantidad', () => {
    const res = suficiente(
      agregarResultadosLider(
        [pregunta({ id: 'p1' })],
        [r('p1', 4), r('p1', 4), r('p1', 2), r('p1', null, { sinInfo: true }), r('p1', 1, { sinInfo: true })],
        5,
        sinMezclar,
      ),
    )
    const p = res.secciones[0].preguntas[0]
    expect(p.respondieron).toBe(3)
    expect(p.promedio).toBe(3.3)
    expect(p.distribucion?.reduce((a, d) => a + d.cantidad, 0)).toBe(3)
  })

  it('promedio de sección es el promedio de los promedios con datos y null si ninguno', () => {
    const preguntas = [
      pregunta({ id: 'a1', seccion: 'A', seccionOrden: 1, orden: 1 }),
      pregunta({ id: 'a2', seccion: 'A', seccionOrden: 1, orden: 2 }),
      pregunta({ id: 'a3', seccion: 'A', seccionOrden: 1, orden: 3 }),
      pregunta({ id: 'b1', seccion: 'B', seccionOrden: 2, orden: 1 }),
    ]
    const res = suficiente(
      agregarResultadosLider(
        preguntas,
        [
          // a1: promedio 2
          r('a1', 2), r('a1', 2), r('a1', 2),
          // a2: promedio 3
          r('a2', 3), r('a2', 3), r('a2', 3),
          // a3: solo 1 valor, sin promedio
          r('a3', 4),
          // b1: sin datos
        ],
        3,
        sinMezclar,
      ),
    )
    expect(res.secciones.map((s) => s.seccion)).toEqual(['A', 'B'])
    expect(res.secciones[0].promedio).toBe(2.5)
    expect(res.secciones[1].promedio).toBeNull()
  })

  it('los comentarios descartan vacíos y espacios, se mezclan con la función dada y no llevan autoría', () => {
    const texto = pregunta({ id: 't1', tipo: 'texto', niveles: [], permiteSinInfo: false })
    const respuestas = [
      r('t1', null, { comentario: 'uno' }),
      r('t1', null, { comentario: '   ' }),
      r('t1', null, { comentario: '' }),
      r('t1', null, { comentario: '  dos  ' }),
      r('t1', null, { comentario: 'tres' }),
    ]
    const entrada = respuestas.map((x) => x.comentario)
    let recibido: string[] = []
    const res = suficiente(
      agregarResultadosLider([texto], respuestas, 5, (xs) => {
        recibido = [...xs]
        return [...xs].reverse()
      }),
    )
    expect(recibido).toEqual(['uno', 'dos', 'tres'])
    expect(res.secciones[0].preguntas[0].comentarios).toEqual(['tres', 'dos', 'uno'])
    expect(res.secciones[0].preguntas[0].promedio).toBeNull()
    expect(respuestas.map((x) => x.comentario)).toEqual(entrada)

    // Un comentario largo se conserva entero (con tres personas que contestaron la pregunta).
    const largo = 'x'.repeat(2000)
    const res2 = suficiente(
      agregarResultadosLider(
        [texto],
        [r('t1', null, { comentario: largo }), r('t1', null, { comentario: 'a' }), r('t1', null, { comentario: 'b' })],
        3,
        sinMezclar,
      ),
    )
    expect(res2.secciones[0].preguntas[0].comentarios).toEqual([largo, 'a', 'b'])
  })

  /**
   * El umbral de 3 cuenta evaluaciones enviadas, no respuestas a la pregunta. Una pregunta de texto
   * contestada por una sola persona mostraba su comentario tal cual: con la forma de escribir de por
   * medio, quien lo lee reconoce a su autor.
   */
  it('los comentarios de una pregunta contestada por menos de 3 personas se retienen y se cuentan', () => {
    const texto = pregunta({ id: 't1', tipo: 'texto', niveles: [], permiteSinInfo: false })
    const res = suficiente(
      agregarResultadosLider(
        [texto],
        [r('t1', null, { comentario: 'solo yo lo escribí' }), r('t1', null, { comentario: 'otro' })],
        5,
        sinMezclar,
      ),
    )
    expect(res.secciones[0].preguntas[0].comentarios).toEqual([])
    expect(res.secciones[0].preguntas[0].comentariosOcultos).toBe(2)
  })

  it('con 3 personas que contestaron, los comentarios se muestran y no hay ocultos', () => {
    const texto = pregunta({ id: 't1', tipo: 'texto', niveles: [], permiteSinInfo: false })
    const res = suficiente(
      agregarResultadosLider(
        [texto],
        [r('t1', null, { comentario: 'a' }), r('t1', null, { comentario: 'b' }), r('t1', null, { comentario: 'c' })],
        3,
        sinMezclar,
      ),
    )
    expect(res.secciones[0].preguntas[0].comentarios).toEqual(['a', 'b', 'c'])
    expect(res.secciones[0].preguntas[0].comentariosOcultos).toBe(0)
  })

  it('la salida no contiene ningún campo de autoría ni de tiempo', () => {
    const preguntas = [pregunta({ id: 'p1' }), pregunta({ id: 't1', tipo: 'texto', niveles: [], orden: 2 })]
    const res = agregarResultadosLider(
      preguntas,
      [r('p1', 1), r('p1', 2), r('p1', 3), r('t1', null, { comentario: 'hola' })],
      3,
      sinMezclar,
    )
    const claves: string[] = []
    const recorrer = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(recorrer)
      else if (x !== null && typeof x === 'object') {
        for (const [k, v] of Object.entries(x)) {
          claves.push(k)
          recorrer(v)
        }
      }
    }
    recorrer(res)
    expect(claves.length).toBeGreaterThan(0)
    const prohibidas = ['asignacion', 'evaluador', 'email', 'fecha', 'creada', 'enviada', 'created', 'updated']
    for (const k of claves) {
      for (const p of prohibidas) expect(k.toLowerCase()).not.toContain(p)
    }
  })

  it('el orden de entrada de las respuestas no cambia ningún número', () => {
    const preguntas = [pregunta({ id: 'p1' }), pregunta({ id: 'p2', orden: 2, tipo: 'escala5', niveles: [] })]
    const respuestas = [
      r('p1', 1), r('p1', 4), r('p1', 2), r('p1', 3),
      r('p2', 5), r('p2', 1), r('p2', 3), r('p2', null, { sinInfo: true }),
    ]
    const a = agregarResultadosLider(preguntas, respuestas, 4, sinMezclar)
    const b = agregarResultadosLider(preguntas, [...respuestas].reverse(), 4, sinMezclar)
    expect(b).toEqual(a)
    const p2 = suficiente(a).secciones[0].preguntas[1]
    expect(p2.promedio).toBe(3)
    expect(p2.distribucion?.map((d) => d.valor)).toEqual([1, 2, 3, 4, 5])
  })

  it('entradas raras no lanzan', () => {
    const preguntas = [pregunta({ id: 'p1' }), pregunta({ id: 't1', tipo: 'texto', niveles: [], orden: 2 })]
    const raras = [
      r('p1', 99),
      r('p1', NaN),
      r('p1', -1),
      r('p1', 2.5),
      r('p1', 2),
      r('p1', 2),
      r('p1', 2),
      r('desconocida', 3),
      { preguntaId: 't1', valor: null, sinInfo: false, comentario: 42 as unknown as string },
      { preguntaId: 't1', valor: null, sinInfo: false, comentario: undefined as unknown as string },
      null as unknown as RespuestaAnonima,
      r('t1', null, { comentario: 'valido' }),
    ]
    const res = suficiente(agregarResultadosLider(preguntas, raras, 3, sinMezclar))
    const p1 = res.secciones[0].preguntas[0]
    expect(p1.respondieron).toBe(3)
    expect(p1.promedio).toBe(2)
    // Una sola persona contestó la pregunta de texto: su comentario se retiene.
    expect(res.secciones[0].preguntas[1].comentarios).toEqual([])
    expect(res.secciones[0].preguntas[1].comentariosOcultos).toBe(1)
    expect(() => agregarResultadosLider(preguntas, undefined as unknown as RespuestaAnonima[], 3)).not.toThrow()
    expect(() => agregarResultadosLider(preguntas, [], NaN)).not.toThrow()
    expect(agregarResultadosLider(preguntas, [], NaN)).toEqual({
      suficiente: false,
      mensaje: AVISO_POCAS_RESPUESTAS,
    })
  })
})
