import { describe, it, expect } from 'vitest'
import { barajar, envioPulseSchema, paraResponder, validarEnvio, type EnvioPulse } from './respuesta'
import type { PreguntaDeRonda, RondaParaResponder } from './tipos'

const PREGUNTAS: PreguntaDeRonda[] = [
  { ronda_id: 'r', orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala' },
  { ronda_id: 'r', orden: 2, texto: '¿Recomendarías MPL?', tipo: 'enps' },
  { ronda_id: 'r', orden: 3, texto: '¿Qué cambiarías?', tipo: 'abierta' },
  { ronda_id: 'r', orden: 4, texto: 'Quiero que RRHH me contacte', tipo: 'contacto' },
]
const SIN_CONTACTO = { pedir: false, mensaje: '' }
const envio = (respuestas: EnvioPulse['respuestas'], contacto = SIN_CONTACTO) => ({ respuestas, contacto })
const COMPLETO: EnvioPulse['respuestas'] = [{ orden: 1, valor: 4 }, { orden: 2, valor: 9 }, { orden: 3, texto: '  Más café  ' }]

describe('envioPulseSchema', () => {
  it('descarta lo que no declara: una persona no se puede colar en el envío', () => {
    const r = envioPulseSchema.safeParse({
      rondaId: '11111111-1111-4111-8111-111111111111', respuestas: COMPLETO, contacto: SIN_CONTACTO,
      employeeId: 'otra-persona', hora: '18:03',
    })
    expect(r.success).toBe(true)
    expect(Object.keys(r.data!).sort()).toEqual(['contacto', 'respuestas', 'rondaId'])
  })
  it('una ronda que no es uuid no pasa', () => {
    expect(envioPulseSchema.safeParse({ rondaId: 'x', respuestas: [], contacto: SIN_CONTACTO }).success).toBe(false)
  })
  it('un comentario de más de 2000 caracteres no pasa', () => {
    const r = envioPulseSchema.safeParse({
      rondaId: '11111111-1111-4111-8111-111111111111',
      respuestas: [{ orden: 3, texto: 'x'.repeat(2001) }], contacto: SIN_CONTACTO,
    })
    expect(r.success).toBe(false)
  })
  it('un mensaje de contacto de más de 1000 caracteres no pasa', () => {
    const r = envioPulseSchema.safeParse({
      rondaId: '11111111-1111-4111-8111-111111111111',
      respuestas: [], contacto: { pedir: true, mensaje: 'x'.repeat(1001) },
    })
    expect(r.success).toBe(false)
  })
})

describe('validarEnvio', () => {
  it('un envío completo da una fila por pregunta respondida: pregunta y valor, nada más', () => {
    const r = validarEnvio(PREGUNTAS, envio(COMPLETO))
    expect(r).toEqual({
      ok: true,
      filas: [
        { orden: 1, valor: 4, texto: null },
        { orden: 2, valor: 9, texto: null },
        { orden: 3, valor: null, texto: 'Más café' },
      ],
      contacto: null,
    })
    if (r.ok) for (const f of r.filas) expect(Object.keys(f).sort()).toEqual(['orden', 'texto', 'valor'])
  })
  it('el comentario es opcional y vacío no se guarda', () => {
    const r = validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 4 }, { orden: 2, valor: 9 }, { orden: 3, texto: '   ' }]))
    expect(r.ok && r.filas.map(f => f.orden)).toEqual([1, 2])
  })
  it('el comentario recortado no pasa de 2000 caracteres', () => {
    const largo = 'x'.repeat(2001)
    expect(validarEnvio(PREGUNTAS, envio([...COMPLETO.slice(0, 2), { orden: 3, texto: largo }])).ok).toBe(false)
  })
  it('escala y eNPS son obligatorias', () => {
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 4 }]))).toEqual({ ok: false, error: 'Falta 1 pregunta por responder' })
    expect(validarEnvio(PREGUNTAS, envio([]))).toEqual({ ok: false, error: 'Faltan 2 preguntas por responder' })
  })
  it('fuera de rango se rechaza diciendo cuál', () => {
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 6 }, { orden: 2, valor: 9 }]))).toEqual({
      ok: false, error: '"Me siento parte de mi equipo" va de 1 a 5',
    })
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 0 }, { orden: 2, valor: 9 }])).ok).toBe(false)
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 3 }, { orden: 2, valor: 11 }])).ok).toBe(false)
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 3 }, { orden: 2, valor: -1 }])).ok).toBe(false)
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 3.5 }, { orden: 2, valor: 9 }])).ok).toBe(false)
  })
  it('los extremos del rango sí pasan: 1 y 5, 0 y 10', () => {
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 1 }, { orden: 2, valor: 0 }])).ok).toBe(true)
    expect(validarEnvio(PREGUNTAS, envio([{ orden: 1, valor: 5 }, { orden: 2, valor: 10 }])).ok).toBe(true)
  })
  it('una pregunta que no existe, o la de contacto como respuesta, se rechaza', () => {
    expect(validarEnvio(PREGUNTAS, envio([...COMPLETO, { orden: 9, valor: 1 }])).ok).toBe(false)
    expect(validarEnvio(PREGUNTAS, envio([...COMPLETO, { orden: 4, texto: 'mi nombre' }])).ok).toBe(false)
  })
  it('la misma pregunta dos veces se rechaza', () => {
    expect(validarEnvio(PREGUNTAS, envio([...COMPLETO, { orden: 1, valor: 5 }]))).toEqual({
      ok: false, error: 'Una pregunta llegó respondida dos veces',
    })
  })
  it('el contacto va aparte, nunca como fila de respuesta', () => {
    const r = validarEnvio(PREGUNTAS, envio(COMPLETO, { pedir: true, mensaje: '  Llámenme  ' }))
    expect(r.ok && r.contacto).toBe('Llámenme')
    expect(JSON.stringify(r.ok && r.filas)).not.toContain('Llámenme')
  })
  it('pedir contacto exige un mensaje', () => {
    expect(validarEnvio(PREGUNTAS, envio(COMPLETO, { pedir: true, mensaje: '   ' }))).toEqual({
      ok: false, error: 'Escribe cómo quieres que te contacten',
    })
  })
  it('un mensaje de contacto de más de 1000 caracteres se rechaza', () => {
    expect(validarEnvio(PREGUNTAS, envio(COMPLETO, { pedir: true, mensaje: 'x'.repeat(1001) })).ok).toBe(false)
  })
  it('sin pedir contacto, un mensaje suelto se ignora', () => {
    const r = validarEnvio(PREGUNTAS, envio(COMPLETO, { pedir: false, mensaje: 'olvidado' }))
    expect(r.ok && r.contacto).toBe(null)
  })
  it('pedir contacto en una ronda que no lo ofrece se rechaza', () => {
    const sinContacto = PREGUNTAS.filter(p => p.tipo !== 'contacto')
    expect(validarEnvio(sinContacto, envio(COMPLETO, { pedir: true, mensaje: '' }))).toEqual({
      ok: false, error: 'Esta encuesta no ofrece la opción de contacto',
    })
  })
})

describe('barajar', () => {
  it('con el azar en 0 da el orden de Fisher-Yates esperado, sin tocar la entrada', () => {
    const entrada = [1, 2, 3, 4]
    expect(barajar(entrada, () => 0)).toEqual([2, 3, 4, 1])
    expect(entrada).toEqual([1, 2, 3, 4])
  })
  it('conserva los mismos elementos', () => {
    expect(barajar(['a', 'b', 'c'], () => 0.99).sort()).toEqual(['a', 'b', 'c'])
  })
  it('es una permutación: mismo largo, mismos elementos, también con azar real', () => {
    const entrada = [1, 2, 3, 4, 5, 6, 7, 8]
    const salida = barajar(entrada)
    expect(salida).toHaveLength(entrada.length)
    expect([...salida].sort((a, b) => a - b)).toEqual(entrada)
    expect(salida).not.toBe(entrada)
  })
  it('con azar distinto da órdenes distintos: el orden de llegada no se conserva', () => {
    let s = 3
    const azar = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
    const ordenes = new Set(Array.from({ length: 30 }, () => barajar([1, 2, 3, 4], azar).join('')))
    expect(ordenes.size).toBeGreaterThan(5)
  })
})

describe('paraResponder', () => {
  it('a la pantalla solo viajan id, nombre, cierre y las preguntas; ni la empresa, ni el corte, ni quién la creó', () => {
    const r: RondaParaResponder = {
      ronda: {
        id: 'r1', nombre: 'Clima de octubre', estado: 'abierta', abre: '2026-10-01', cierra: '2026-10-31',
        empresa_id: 'mpl', departamento_id: null, sede: null, corte: 'sede',
        creada_por: 'rrhh@mpl.hn', created_at: '2026-10-01T12:00:00Z', mezclada_el: null,
      },
      preguntas: PREGUNTAS.slice(0, 1),
    }
    const e = paraResponder(r)
    expect(e).toEqual({
      id: 'r1', nombre: 'Clima de octubre', cierra: '2026-10-31',
      preguntas: [{ orden: 1, texto: 'Me siento parte de mi equipo', tipo: 'escala' }],
    })
    const json = JSON.stringify(e)
    expect(json).not.toContain('rrhh@mpl.hn')
    expect(json).not.toContain('corte')
    expect(json).not.toContain('ronda_id')
  })
})
