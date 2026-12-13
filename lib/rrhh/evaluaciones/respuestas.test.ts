import { describe, expect, it } from 'vitest'
import {
  estaRespondida,
  hitoAlcanzado,
  mensajeDeAnimo,
  progreso,
  puedeResponder,
  textoDePregunta,
  validarRespuesta,
  type PreguntaDelCuestionario,
  type RespuestaDada,
} from './respuestas'

function pregunta(parcial: Partial<PreguntaDelCuestionario> = {}): PreguntaDelCuestionario {
  return {
    id: 'p1',
    seccion: 'Liderazgo',
    seccionOrden: 1,
    orden: 1,
    texto: 'Comunica con claridad',
    tipo: 'niveles',
    niveles: ['Nunca', 'A veces', 'Casi siempre', 'Siempre'],
    obligatoria: true,
    permiteSinInfo: false,
    ...parcial,
  }
}

const cincoNiveles = ['a', 'b', 'c', 'd', 'e']

describe('validarRespuesta', () => {
  it('acepta un nivel entero dentro de rango y rechaza 0, N+1, 2.5, \'3\' y null', () => {
    const p = pregunta()
    const ok = validarRespuesta(p, { valor: 3 })
    expect(ok).toEqual({ ok: true, respuesta: { valor: 3, sinInfo: false, comentario: '' } })
    expect(validarRespuesta(p, { valor: 1 }).ok).toBe(true)
    expect(validarRespuesta(p, { valor: 4 }).ok).toBe(true)
    for (const malo of [0, 5, 2.5, '3', null]) {
      expect(validarRespuesta(p, { valor: malo }).ok).toBe(false)
    }
  })

  it('usa el máximo de ESA pregunta: 4 es válido con 5 niveles y no con 4 niveles (valida 5 niveles → 5 sí, 4 niveles → 5 no)', () => {
    const cinco = pregunta({ niveles: cincoNiveles })
    const cuatro = pregunta({ niveles: ['a', 'b', 'c', 'd'] })
    expect(validarRespuesta(cinco, { valor: 5 }).ok).toBe(true)
    expect(validarRespuesta(cinco, { valor: 4 }).ok).toBe(true)
    expect(validarRespuesta(cuatro, { valor: 4 }).ok).toBe(true)
    expect(validarRespuesta(cuatro, { valor: 5 }).ok).toBe(false)
  })

  it('acepta escala5 de 1 a 5', () => {
    const p = pregunta({ tipo: 'escala5', niveles: [] })
    expect(validarRespuesta(p, { valor: 5 }).ok).toBe(true)
    expect(validarRespuesta(p, { valor: 6 }).ok).toBe(false)
  })

  it('acepta sinInfo solo si la pregunta lo permite y fuerza valor nulo; lo rechaza en una pregunta que no lo permite y en tipo texto', () => {
    const permite = pregunta({ permiteSinInfo: true })
    expect(validarRespuesta(permite, { sinInfo: true })).toEqual({
      ok: true,
      respuesta: { valor: null, sinInfo: true, comentario: '' },
    })
    expect(validarRespuesta(pregunta({ permiteSinInfo: false }), { sinInfo: true }).ok).toBe(false)
    const texto = pregunta({ tipo: 'texto', niveles: [], permiteSinInfo: true })
    expect(validarRespuesta(texto, { sinInfo: true }).ok).toBe(false)
  })

  it('rechaza sinInfo verdadero con valor dado', () => {
    const p = pregunta({ permiteSinInfo: true })
    expect(validarRespuesta(p, { sinInfo: true, valor: 2 }).ok).toBe(false)
  })

  it('de tipo texto recorta el comentario, rechaza más de 2000 caracteres y acepta exactamente 2000', () => {
    const p = pregunta({ tipo: 'texto', niveles: [], obligatoria: false })
    expect(validarRespuesta(p, { comentario: '  hola  ' })).toEqual({
      ok: true,
      respuesta: { valor: null, sinInfo: false, comentario: 'hola' },
    })
    expect(validarRespuesta(p, { comentario: 'a'.repeat(2000) }).ok).toBe(true)
    expect(validarRespuesta(p, { comentario: 'a'.repeat(2001) }).ok).toBe(false)
    expect(validarRespuesta(p, { comentario: ' ' + 'a'.repeat(2000) + ' ' }).ok).toBe(true)
  })

  it('de tipo texto fuerza valor nulo y de nivel fuerza comentario vacío', () => {
    const t = pregunta({ tipo: 'texto', niveles: [] })
    expect(validarRespuesta(t, { valor: 3, comentario: 'x' })).toEqual({
      ok: true,
      respuesta: { valor: null, sinInfo: false, comentario: 'x' },
    })
    const n = validarRespuesta(pregunta(), { valor: 2, comentario: 'ignorado' })
    expect(n).toEqual({ ok: true, respuesta: { valor: 2, sinInfo: false, comentario: '' } })
  })

  it('no lanza con undefined, objetos y números donde esperaba texto', () => {
    const t = pregunta({ tipo: 'texto', niveles: [] })
    const n = pregunta({ permiteSinInfo: true })
    const raros: unknown[] = [undefined, null, {}, [], 42, true, Symbol.iterator]
    for (const r of raros) {
      expect(() => validarRespuesta(t, { comentario: r, valor: r, sinInfo: r })).not.toThrow()
      expect(() => validarRespuesta(n, { comentario: r, valor: r, sinInfo: r })).not.toThrow()
    }
    expect(() => validarRespuesta(t, {})).not.toThrow()
    expect(() => validarRespuesta(t, undefined as never)).not.toThrow()
    expect(() => validarRespuesta(t, null as never)).not.toThrow()
    expect(validarRespuesta(t, { comentario: 42 }).ok).toBe(true)
    expect(validarRespuesta(t, { comentario: {} })).toEqual({
      ok: true,
      respuesta: { valor: null, sinInfo: false, comentario: '' },
    })
  })
})

describe('estaRespondida', () => {
  it('distingue texto vacío o de solo espacios de uno con contenido', () => {
    const p = pregunta({ tipo: 'texto', niveles: [] })
    const dada = (comentario: string): RespuestaDada => ({
      preguntaId: 'p1',
      valor: null,
      sinInfo: false,
      comentario,
    })
    expect(estaRespondida(p, dada(''))).toBe(false)
    expect(estaRespondida(p, dada('   \n '))).toBe(false)
    expect(estaRespondida(p, dada('algo'))).toBe(true)
    expect(estaRespondida(p, undefined)).toBe(false)
  })

  it('en niveles cuenta sinInfo o un valor', () => {
    const p = pregunta()
    expect(estaRespondida(p, { preguntaId: 'p1', valor: 2, sinInfo: false, comentario: '' })).toBe(true)
    expect(estaRespondida(p, { preguntaId: 'p1', valor: null, sinInfo: true, comentario: '' })).toBe(true)
    expect(estaRespondida(p, { preguntaId: 'p1', valor: null, sinInfo: false, comentario: '' })).toBe(false)
    expect(estaRespondida(p, undefined)).toBe(false)
  })
})

describe('progreso', () => {
  const dada = (preguntaId: string, valor: number | null): RespuestaDada => ({
    preguntaId,
    valor,
    sinInfo: false,
    comentario: '',
  })

  it('cuenta solo obligatorias, da faltanObligatorias correcto y porcentaje 100 cuando no hay obligatorias', () => {
    const preguntas = [
      pregunta({ id: 'a' }),
      pregunta({ id: 'b' }),
      pregunta({ id: 'c' }),
      pregunta({ id: 'd', obligatoria: false }),
    ]
    const r = progreso(preguntas, [dada('a', 2), dada('d', 1)])
    expect(r).toEqual({ respondidas: 1, total: 3, faltanObligatorias: 2, porcentaje: 33 })

    const ninguna = progreso([pregunta({ id: 'x', obligatoria: false })], [])
    expect(ninguna).toEqual({ respondidas: 0, total: 0, faltanObligatorias: 0, porcentaje: 100 })
    expect(progreso([], []).porcentaje).toBe(100)

    const todas = progreso(preguntas.slice(0, 3), [dada('a', 1), dada('b', 1), dada('c', 1)])
    expect(todas.porcentaje).toBe(100)
    expect(todas.faltanObligatorias).toBe(0)
  })
})

describe('mensajeDeAnimo', () => {
  it('devuelve el texto de cada tramo, incluido «Te faltan solo 2» con 2 pendientes y el de «todo respondido» con 100 %', () => {
    expect(mensajeDeAnimo({ respondidas: 0, total: 10 })).toBe('Empecemos: elige una opción en cada pregunta')
    expect(mensajeDeAnimo({ respondidas: 2, total: 10 })).toBe('¡Buen comienzo! Cada respuesta cuenta')
    expect(mensajeDeAnimo({ respondidas: 5, total: 10 })).toBe('Vas por buen camino')
    expect(mensajeDeAnimo({ respondidas: 6, total: 10 })).toBe('¡Ya vas por la mitad!')
    expect(mensajeDeAnimo({ respondidas: 8, total: 10 })).toBe('¡Casi listo! Te faltan solo 2')
    expect(mensajeDeAnimo({ respondidas: 9, total: 10 })).toBe('¡Casi listo! Te faltan solo 1')
    expect(mensajeDeAnimo({ respondidas: 10, total: 10 })).toBe(
      '¡Todo respondido! Ya puedes enviar tu evaluación',
    )
  })

  it('sin obligatorias cuenta como todo respondido', () => {
    expect(mensajeDeAnimo({ respondidas: 0, total: 0 })).toBe(
      '¡Todo respondido! Ya puedes enviar tu evaluación',
    )
  })
})

describe('hitoAlcanzado', () => {
  it('devuelve 50 al pasar de 40 a 55, 100 al pasar de 90 a 100, null al pasar de 30 a 40 y null al bajar', () => {
    expect(hitoAlcanzado(40, 55)).toBe(50)
    expect(hitoAlcanzado(90, 100)).toBe(100)
    expect(hitoAlcanzado(30, 40)).toBeNull()
    expect(hitoAlcanzado(60, 40)).toBeNull()
  })

  it('devuelve el mayor hito cruzado y no repite el que ya estaba', () => {
    expect(hitoAlcanzado(10, 80)).toBe(75)
    expect(hitoAlcanzado(0, 25)).toBe(25)
    expect(hitoAlcanzado(25, 30)).toBeNull()
    expect(hitoAlcanzado(50, 50)).toBeNull()
  })
})

describe('puedeResponder', () => {
  const asignacion = { estado: 'pendiente' as const }
  const abierto = { estado: 'abierto' as const, cierre: '2026-12-31' }

  it('rechaza ciclo cerrado, ciclo abierto con cierre anterior a hoy y firmada verdadero; acepta el mismo día del cierre', () => {
    expect(puedeResponder(asignacion, abierto, '2026-12-11')).toEqual({ ok: true })
    expect(puedeResponder(asignacion, abierto, '2026-12-31')).toEqual({ ok: true })
    expect(puedeResponder(asignacion, { estado: 'cerrado', cierre: '2026-12-31' }, '2026-12-11')).toEqual({
      ok: false,
      motivo: 'ciclo_cerrado',
    })
    expect(puedeResponder(asignacion, { estado: 'borrador', cierre: '2026-12-31' }, '2026-12-11')).toEqual({
      ok: false,
      motivo: 'ciclo_cerrado',
    })
    expect(puedeResponder(asignacion, abierto, '2027-01-01')).toEqual({ ok: false, motivo: 'ciclo_cerrado' })
    expect(puedeResponder(asignacion, abierto, '2026-12-11', true)).toEqual({ ok: false, motivo: 'firmada' })
  })

  it('una asignación enviada con ciclo abierto todavía puede editarse', () => {
    expect(puedeResponder({ estado: 'enviada' }, abierto, '2026-12-11')).toEqual({ ok: true })
  })
})

describe('textoDePregunta', () => {
  it('usa textoOtro al evaluar a otra persona solo si no está vacío', () => {
    const p = { texto: 'Comunico con claridad', textoOtro: 'Comunica con claridad' }
    expect(textoDePregunta(p, 'auto')).toBe('Comunico con claridad')
    expect(textoDePregunta(p, 'lider')).toBe('Comunica con claridad')
    expect(textoDePregunta(p, 'equipo')).toBe('Comunica con claridad')
    expect(textoDePregunta({ ...p, textoOtro: '' }, 'lider')).toBe('Comunico con claridad')
    expect(textoDePregunta({ ...p, textoOtro: '   ' }, 'equipo')).toBe('Comunico con claridad')
  })
})
