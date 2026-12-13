import { describe, expect, it } from 'vitest'
import {
  compararLados,
  EXPLICACION_NO_FIRMABLE,
  jefaturaVeAutoevaluacion,
  laMasReciente,
  promedioPorSeccion,
  puedeFirmarEvaluacion,
  validarComentarioFirma,
  validarNotas,
} from './firma'
import type { PreguntaDelCuestionario, RespuestaDada } from './respuestas'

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
    permiteSinInfo: true,
    ...parcial,
  }
}

function respuesta(parcial: Partial<RespuestaDada> = {}): RespuestaDada {
  return { preguntaId: 'p1', valor: 3, sinInfo: false, comentario: '', ...parcial }
}

describe('validarNotas', () => {
  it('acepta vacío y undefined como cadenas vacías', () => {
    const vacio = { ok: true, notas: { comentario: '', plan: '' } }
    expect(validarNotas({ comentario: '', plan: '' })).toEqual(vacio)
    expect(validarNotas({})).toEqual(vacio)
    expect(validarNotas({ comentario: undefined, plan: undefined })).toEqual(vacio)
    expect(validarNotas(undefined)).toEqual(vacio)
  })

  it('recorta cada texto', () => {
    expect(validarNotas({ comentario: '  hola  ', plan: '\n plan \t' })).toEqual({
      ok: true,
      notas: { comentario: 'hola', plan: 'plan' },
    })
  })

  it('rechaza 2001 caracteres y acepta 2000 exactos', () => {
    expect(validarNotas({ comentario: 'a'.repeat(2001), plan: '' }).ok).toBe(false)
    expect(validarNotas({ comentario: '', plan: 'a'.repeat(2001) }).ok).toBe(false)
    expect(validarNotas({ comentario: 'a'.repeat(2000), plan: 'b'.repeat(2000) }).ok).toBe(true)
  })

  it('rechaza números y objetos como texto', () => {
    expect(validarNotas({ comentario: 5, plan: '' }).ok).toBe(false)
    expect(validarNotas({ comentario: '', plan: { x: 1 } }).ok).toBe(false)
    expect(validarNotas({ comentario: null, plan: '' }).ok).toBe(false)
    expect(validarNotas(7).ok).toBe(false)
  })
})

describe('validarComentarioFirma', () => {
  it('acepta vacío y undefined', () => {
    expect(validarComentarioFirma('')).toEqual({ ok: true, comentario: '' })
    expect(validarComentarioFirma(undefined)).toEqual({ ok: true, comentario: '' })
    expect(validarComentarioFirma('  ok  ')).toEqual({ ok: true, comentario: 'ok' })
  })

  it('rechaza 2001 caracteres y acepta 2000', () => {
    expect(validarComentarioFirma('a'.repeat(2001)).ok).toBe(false)
    expect(validarComentarioFirma('a'.repeat(2000)).ok).toBe(true)
  })

  it('rechaza tipos raros', () => {
    expect(validarComentarioFirma(3).ok).toBe(false)
    expect(validarComentarioFirma({}).ok).toBe(false)
    expect(validarComentarioFirma(null).ok).toBe(false)
  })
})

describe('puedeFirmarEvaluacion', () => {
  const base = {
    esElEvaluado: true,
    tipo: 'equipo' as const,
    estado: 'enviada' as const,
    firmadaEl: null as string | null,
    esLaMasReciente: true,
    autoevaluacionEnviada: true,
    estadoCiclo: 'abierto' as const,
  }

  it('acepta el caso feliz', () => {
    expect(puedeFirmarEvaluacion(base)).toEqual({ ok: true })
  })

  it('acepta con el ciclo cerrado', () => {
    expect(puedeFirmarEvaluacion({ ...base, estadoCiclo: 'cerrado' })).toEqual({ ok: true })
  })

  it('rechaza si no es la persona evaluada', () => {
    expect(puedeFirmarEvaluacion({ ...base, esElEvaluado: false })).toEqual({
      ok: false,
      motivo: 'no_es_el_evaluado',
    })
  })

  it('rechaza el tipo lider (no_aplica)', () => {
    expect(puedeFirmarEvaluacion({ ...base, tipo: 'lider' })).toEqual({ ok: false, motivo: 'no_aplica' })
  })

  it('rechaza el tipo auto (no_aplica)', () => {
    expect(puedeFirmarEvaluacion({ ...base, tipo: 'auto' })).toEqual({ ok: false, motivo: 'no_aplica' })
  })

  it('rechaza si no está enviada', () => {
    expect(puedeFirmarEvaluacion({ ...base, estado: 'en_curso' })).toEqual({
      ok: false,
      motivo: 'no_enviada',
    })
    expect(puedeFirmarEvaluacion({ ...base, estado: 'pendiente' })).toEqual({
      ok: false,
      motivo: 'no_enviada',
    })
  })

  it('rechaza si ya está firmada', () => {
    expect(puedeFirmarEvaluacion({ ...base, firmadaEl: '2026-12-01T10:00:00Z' })).toEqual({
      ok: false,
      motivo: 'ya_firmada',
    })
  })

  it('rechaza si no es la más reciente', () => {
    expect(puedeFirmarEvaluacion({ ...base, esLaMasReciente: false })).toEqual({
      ok: false,
      motivo: 'no_es_la_ultima',
    })
  })

  it('rechaza si falta la autoevaluación enviada', () => {
    expect(puedeFirmarEvaluacion({ ...base, autoevaluacionEnviada: false })).toEqual({
      ok: false,
      motivo: 'falta_autoevaluacion',
    })
  })

  it('rechaza con el ciclo en borrador', () => {
    expect(puedeFirmarEvaluacion({ ...base, estadoCiclo: 'borrador' })).toEqual({
      ok: false,
      motivo: 'ciclo_no_abierto',
    })
  })

  it('tiene una explicación en tuteo para cada motivo', () => {
    const motivos = [
      'no_es_el_evaluado',
      'no_aplica',
      'no_enviada',
      'ya_firmada',
      'no_es_la_ultima',
      'falta_autoevaluacion',
      'ciclo_no_abierto',
    ] as const
    for (const m of motivos) {
      expect(EXPLICACION_NO_FIRMABLE[m].length).toBeGreaterThan(0)
      expect(EXPLICACION_NO_FIRMABLE[m]).not.toMatch(/\b(tenés|firmá|elegí|vos)\b/i)
    }
  })
})

describe('laMasReciente', () => {
  it('elige la de enviadaEl mayor', () => {
    expect(
      laMasReciente([
        { id: 'a', estado: 'enviada', enviadaEl: '2026-01-01T00:00:00Z' },
        { id: 'b', estado: 'enviada', enviadaEl: '2026-03-01T00:00:00Z' },
        { id: 'c', estado: 'enviada', enviadaEl: '2026-02-01T00:00:00Z' },
      ]),
    ).toBe('b')
  })

  it('ignora las no enviadas', () => {
    expect(
      laMasReciente([
        { id: 'a', estado: 'enviada', enviadaEl: '2026-01-01T00:00:00Z' },
        { id: 'b', estado: 'en_curso', enviadaEl: '2026-05-01T00:00:00Z' },
        { id: 'c', estado: 'enviada', enviadaEl: null },
      ]),
    ).toBe('a')
  })

  it('devuelve null si no hay ninguna enviada', () => {
    expect(laMasReciente([])).toBeNull()
    expect(laMasReciente([{ id: 'a', estado: 'pendiente', enviadaEl: null }])).toBeNull()
  })

  it('desempata por id mayor', () => {
    expect(
      laMasReciente([
        { id: 'a', estado: 'enviada', enviadaEl: '2026-01-01T00:00:00Z' },
        { id: 'c', estado: 'enviada', enviadaEl: '2026-01-01T00:00:00Z' },
        { id: 'b', estado: 'enviada', enviadaEl: '2026-01-01T00:00:00Z' },
      ]),
    ).toBe('c')
  })
})

describe('jefaturaVeAutoevaluacion', () => {
  it('es verdadero con política activa y visibleAntes', () => {
    expect(jefaturaVeAutoevaluacion({ activa: true, visibleAntes: true }, 'en_curso')).toBe(true)
  })

  it('es verdadero con política activa y autoevaluación enviada', () => {
    expect(jefaturaVeAutoevaluacion({ activa: true, visibleAntes: false }, 'enviada')).toBe(true)
  })

  it('es falso con política inactiva', () => {
    expect(jefaturaVeAutoevaluacion({ activa: false, visibleAntes: true }, 'enviada')).toBe(false)
  })

  it('es falso si la autoevaluación está ausente', () => {
    expect(jefaturaVeAutoevaluacion({ activa: true, visibleAntes: true }, 'ausente')).toBe(false)
  })

  it('es falso con visibleAntes apagado y la autoevaluación en curso', () => {
    expect(jefaturaVeAutoevaluacion({ activa: true, visibleAntes: false }, 'en_curso')).toBe(false)
  })
})

describe('compararLados', () => {
  it('alinea por pregunta en el orden de entrada y deja null el lado sin respuesta', () => {
    const preguntas = [pregunta({ id: 'p1' }), pregunta({ id: 'p2', texto: 'Otra' })]
    const filas = compararLados(
      preguntas,
      [respuesta({ preguntaId: 'p1', valor: 2 })],
      [respuesta({ preguntaId: 'p2', valor: 4 })],
    )
    expect(filas).toHaveLength(2)
    expect(filas[0].preguntaId).toBe('p1')
    expect(filas[0].auto).toEqual({ valor: 2, sinInfo: false, comentario: '' })
    expect(filas[0].lider).toBeNull()
    expect(filas[1].preguntaId).toBe('p2')
    expect(filas[1].auto).toBeNull()
    expect(filas[1].lider?.valor).toBe(4)
    expect(filas[1].texto).toBe('Otra')
    expect(filas[0].niveles).toEqual(['Nunca', 'A veces', 'Casi siempre', 'Siempre'])
  })

  it('conserva sinInfo y comentario', () => {
    const filas = compararLados(
      [pregunta()],
      [respuesta({ valor: null, sinInfo: true })],
      [respuesta({ valor: 3, comentario: 'bien' })],
    )
    expect(filas[0].auto).toEqual({ valor: null, sinInfo: true, comentario: '' })
    expect(filas[0].lider).toEqual({ valor: 3, sinInfo: false, comentario: 'bien' })
  })
})

describe('promedioPorSeccion', () => {
  it('excluye sinInfo y tipo texto, redondea a 1 decimal y respeta el orden de aparición', () => {
    const preguntas = [
      pregunta({ id: 'a1', seccion: 'Equipo' }),
      pregunta({ id: 'a2', seccion: 'Equipo' }),
      pregunta({ id: 'a3', seccion: 'Equipo' }),
      pregunta({ id: 'a4', seccion: 'Equipo', tipo: 'texto', niveles: [] }),
      pregunta({ id: 'b1', seccion: 'Resultados' }),
    ]
    const auto = [
      respuesta({ preguntaId: 'a1', valor: 1 }),
      respuesta({ preguntaId: 'a2', valor: 2 }),
      respuesta({ preguntaId: 'a3', valor: null, sinInfo: true }),
      respuesta({ preguntaId: 'a4', valor: null, comentario: 'texto' }),
    ]
    const lider = [
      respuesta({ preguntaId: 'a1', valor: 4 }),
      respuesta({ preguntaId: 'a2', valor: 4 }),
      respuesta({ preguntaId: 'a3', valor: 3 }),
      respuesta({ preguntaId: 'b1', valor: 3 }),
    ]
    const r = promedioPorSeccion(compararLados(preguntas, auto, lider))
    expect(r.map((s) => s.seccion)).toEqual(['Equipo', 'Resultados'])
    expect(r[0]).toEqual({ seccion: 'Equipo', auto: 1.5, lider: 3.7 })
    expect(r[1]).toEqual({ seccion: 'Resultados', auto: null, lider: 3 })
  })

  it('devuelve null sin datos', () => {
    const r = promedioPorSeccion(
      compararLados([pregunta()], [respuesta({ valor: null, sinInfo: true })], []),
    )
    expect(r).toEqual([{ seccion: 'Liderazgo', auto: null, lider: null }])
  })
})
