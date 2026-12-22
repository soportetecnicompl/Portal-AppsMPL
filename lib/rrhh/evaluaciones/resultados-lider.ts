/**
 * Reglas puras de los resultados anónimos de la evaluación al líder: agregan las respuestas de
 * quienes evaluaron y aplican el mínimo de anonimato.
 *
 * Módulo PURO y apto para cliente: sin Supabase, sin `server-only`, sin `new Date()`. Nunca lanza
 * ante entradas raras (las ignora). Es crítico para el anonimato: la salida NO lleva ningún campo
 * de autoría ni de tiempo, y la entrada (`RespuestaAnonima`) tampoco los trae.
 */

import type { TipoRespuesta } from './dominio'
import { valorMaximo, type PreguntaDelCuestionario } from './respuestas'

export const MINIMO_RESPUESTAS = 3
export const AVISO_POCAS_RESPUESTAS = 'Aún no hay suficientes respuestas para proteger el anonimato'

/** Una respuesta sin saber de quién es ni cuándo se dio. */
export interface RespuestaAnonima {
  preguntaId: string
  valor: number | null
  sinInfo: boolean
  comentario: string
}

export interface ResultadoPregunta {
  preguntaId: string
  seccion: string
  texto: string
  tipo: TipoRespuesta
  niveles: string[]
  promedio: number | null
  respondieron: number | null
  distribucion: { valor: number; etiqueta: string; cantidad: number }[] | null
  comentarios: string[]
  /**
   * Cuántos comentarios se retuvieron porque menos de `MINIMO_RESPUESTAS` personas contestaron esa
   * pregunta. Con tres evaluadores y un solo comentario, quien lo lee reconoce a su autor por la forma
   * de escribir: el anonimato de las cifras no alcanza para el texto libre.
   */
  comentariosOcultos: number
}

export type ResultadoLider =
  | { suficiente: false; mensaje: string }
  | {
      suficiente: true
      respondieron: number
      secciones: { seccion: string; promedio: number | null; preguntas: ResultadoPregunta[] }[]
    }

function barajar(xs: string[]): string[] {
  const out = [...xs]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function redondear1(n: number): number {
  return Math.round(n * 10) / 10
}

export function agregarResultadosLider(
  preguntas: readonly PreguntaDelCuestionario[],
  respuestas: readonly RespuestaAnonima[],
  enviadas: number,
  mezclar: (xs: string[]) => string[] = barajar,
): ResultadoLider {
  if (typeof enviadas !== 'number' || !Number.isFinite(enviadas) || enviadas < MINIMO_RESPUESTAS) {
    return { suficiente: false, mensaje: AVISO_POCAS_RESPUESTAS }
  }

  const porPregunta = new Map<string, RespuestaAnonima[]>()
  for (const r of Array.isArray(respuestas) ? respuestas : []) {
    if (r === null || typeof r !== 'object' || typeof r.preguntaId !== 'string') continue
    const lista = porPregunta.get(r.preguntaId)
    if (lista) lista.push(r)
    else porPregunta.set(r.preguntaId, [r])
  }

  const secciones: { seccion: string; promedio: number | null; preguntas: ResultadoPregunta[] }[] = []
  const indiceSeccion = new Map<string, number>()

  for (const p of preguntas) {
    const dadas = porPregunta.get(p.id) ?? []
    const max = valorMaximo(p)

    const valores: number[] = []
    if (p.tipo !== 'texto') {
      for (const r of dadas) {
        if (r.sinInfo === true) continue
        const v = r.valor
        if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max) valores.push(v)
      }
    }

    const comentariosLimpios: string[] = []
    for (const r of dadas) {
      if (typeof r.comentario !== 'string') continue
      const c = r.comentario.trim()
      if (c.length > 0) comentariosLimpios.push(c)
    }

    // Cuántas personas contestaron ESTA pregunta (con un valor válido o con un comentario). El texto
    // libre solo se muestra si fueron al menos `MINIMO_RESPUESTAS`: el umbral de arriba cuenta
    // evaluaciones enviadas, no respuestas a la pregunta, y una pregunta de texto contestada por una
    // sola persona mostraba su comentario tal cual.
    const contestaron = dadas.filter(r => {
      if (r === null || typeof r !== 'object' || r.sinInfo === true) return false
      const v = r.valor
      const conValor = typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max
      return conValor || (typeof r.comentario === 'string' && r.comentario.trim().length > 0)
    }).length
    const comentariosVisibles = contestaron >= MINIMO_RESPUESTAS

    const conDatos = valores.length >= MINIMO_RESPUESTAS
    let promedio: number | null = null
    let distribucion: ResultadoPregunta['distribucion'] = null
    if (conDatos) {
      promedio = redondear1(valores.reduce((a, v) => a + v, 0) / valores.length)
      distribucion = []
      for (let nivel = 1; nivel <= max; nivel += 1) {
        distribucion.push({
          valor: nivel,
          etiqueta: p.tipo === 'niveles' ? (p.niveles[nivel - 1] ?? String(nivel)) : String(nivel),
          cantidad: valores.filter((v) => v === nivel).length,
        })
      }
    }

    const resultado: ResultadoPregunta = {
      preguntaId: p.id,
      seccion: p.seccion,
      texto: p.texto,
      tipo: p.tipo,
      niveles: [...p.niveles],
      promedio,
      respondieron: conDatos ? valores.length : null,
      distribucion,
      comentarios: comentariosVisibles && comentariosLimpios.length > 0 ? mezclar([...comentariosLimpios]) : [],
      comentariosOcultos: comentariosVisibles ? 0 : comentariosLimpios.length,
    }

    let idx = indiceSeccion.get(p.seccion)
    if (idx === undefined) {
      idx = secciones.length
      indiceSeccion.set(p.seccion, idx)
      secciones.push({ seccion: p.seccion, promedio: null, preguntas: [] })
    }
    secciones[idx].preguntas.push(resultado)
  }

  for (const s of secciones) {
    const promedios = s.preguntas.map((q) => q.promedio).filter((x): x is number => x !== null)
    s.promedio =
      promedios.length > 0 ? redondear1(promedios.reduce((a, v) => a + v, 0) / promedios.length) : null
  }

  return { suficiente: true, respondieron: enviadas, secciones }
}
