import { alcanzaUmbral, clavesVisibles } from './privacidad'
import { type CorteResultados, type PreguntaDeRonda, type RespuestaPulse } from './tipos'

/**
 * Los números del Pulse, ya con la privacidad aplicada (spec §4 y §7).
 *
 * Módulo PURO. Recibe respuestas que no tienen persona ni hora y devuelve cortes que, si no
 * alcanzan el umbral, no llevan ni una cifra: el oculto es `{ clave, etiqueta, visible: false }`.
 * El servidor manda ESTO al navegador; las respuestas crudas no salen de resultados-server.ts.
 */

export const SIN_DEPARTAMENTO = 'sin-departamento'
export const SIN_SEDE = 'sin-sede'
/** La única entrada de los cortes ocultos de un nivel: sin nombre y sin cuántos son. */
export const CLAVE_OTROS = 'otros'
export const ETIQUETA_OTROS = 'Otros grupos (menores al mínimo)'

/** La sede como corte: sin espacios y en mayúsculas ('tgu' y ' TGU' son TGU); vacía o nula = SIN_SEDE. */
export function claveSede(sede: string | null | undefined): string {
  return (sede ?? '').trim().toUpperCase() || SIN_SEDE
}

export interface ResumenEnps {
  promotores: number
  pasivos: number
  detractores: number
  /** Promotores menos detractores, en puntos de −100 a 100. */
  valor: number
}

/**
 * Una pregunta con menos respuestas que el umbral dentro de un corte visible viaja sin ninguna
 * cifra: un opcional contestado por 2 personas las dejaría a la vista.
 */
export type ResumenPregunta =
  | {
      orden: number
      texto: string
      tipo: 'escala' | 'enps'
      visible: true
      n: number
      promedio: number
      /** Cuántas respuestas de cada valor: índice 0 = 1 en la escala, = 0 en el eNPS. */
      distribucion: number[]
      enps: ResumenEnps | null
    }
  | { orden: number; texto: string; tipo: 'escala' | 'enps'; visible: false }

export type ResultadoCorte =
  | {
      clave: string
      etiqueta: string
      visible: true
      respuestas: number
      elegibles: number | null
      tasa: number | null
      preguntas: ResumenPregunta[]
    }
  | { clave: string; etiqueta: string; visible: false }

export interface ComentariosPregunta {
  orden: number
  texto: string
  comentarios: string[]
}

export interface ResultadosPulse {
  total: ResultadoCorte
  /** El único nivel publicado en esta ronda. */
  corte: CorteResultados
  /** Los visibles, por nombre; y al final, si hubo alguno oculto, UNA entrada `CLAVE_OTROS` sin cifras. */
  cortes: ResultadoCorte[]
  comentarios: ComentariosPregunta[]
}

export interface ResultadoEquipo {
  equipo: ResultadoCorte
  comentarios: ComentariosPregunta[]
}

/** Colaboradores activos hoy en el destino, en total y por corte: el denominador de la tasa. */
export interface Elegibles {
  total: number
  porDepartamento: ReadonlyMap<string, number>
  porSede: ReadonlyMap<string, number>
}

type Cerrada = PreguntaDeRonda & { tipo: 'escala' | 'enps' }
const esCerrada = (p: PreguntaDeRonda): p is Cerrada => p.tipo === 'escala' || p.tipo === 'enps'

/**
 * La pregunta con la que se cuentan personas: la primera de escala o eNPS. Son obligatorias, así
 * que cada persona deja exactamente una fila en ella. Null si la ronda no tiene ninguna (no se
 * puede abrir así: ver rondas.ts).
 */
export function ordenDeConteo(preguntas: readonly PreguntaDeRonda[]): number | null {
  const ordenes = preguntas.filter(esCerrada).map(p => p.orden)
  return ordenes.length === 0 ? null : Math.min(...ordenes)
}

/** Cuántas personas respondieron, contando filas de la pregunta de conteo. */
export function respondentes(
  preguntas: readonly PreguntaDeRonda[], respuestas: readonly RespuestaPulse[],
): number {
  const orden = ordenDeConteo(preguntas)
  if (orden === null) return 0
  return respuestas.filter(r => r.orden_pregunta === orden).length
}

export function promedio(valores: readonly number[]): number {
  if (valores.length === 0) return 0
  return Math.round((valores.reduce((s, v) => s + v, 0) / valores.length) * 10) / 10
}

export function enps(valores: readonly number[]): ResumenEnps {
  const promotores = valores.filter(v => v >= 9).length
  const detractores = valores.filter(v => v <= 6).length
  const pasivos = valores.length - promotores - detractores
  const valor = valores.length === 0 ? 0 : Math.round(((promotores - detractores) / valores.length) * 100)
  return { promotores, pasivos, detractores, valor }
}

/** Porcentaje entero, topado en 100 (el padrón de hoy puede ser menor que el del día en que se respondió). */
export function tasaRespuesta(respuestas: number, elegibles: number | null): number | null {
  if (elegibles === null || elegibles <= 0) return null
  return Math.min(100, Math.round((respuestas / elegibles) * 100))
}

export function resumirPreguntas(
  preguntas: readonly PreguntaDeRonda[], respuestas: readonly RespuestaPulse[],
): ResumenPregunta[] {
  return preguntas
    .filter(esCerrada)
    .sort((a, b) => a.orden - b.orden)
    .map(p => {
      const valores = respuestas
        .filter(r => r.orden_pregunta === p.orden && r.valor !== null)
        .map(r => r.valor as number)
      if (!alcanzaUmbral(valores.length)) {
        return { orden: p.orden, texto: p.texto, tipo: p.tipo, visible: false as const }
      }
      const minimo = p.tipo === 'escala' ? 1 : 0
      const distribucion = new Array<number>(p.tipo === 'escala' ? 5 : 11).fill(0)
      for (const v of valores) {
        const i = v - minimo
        if (i >= 0 && i < distribucion.length) distribucion[i] = (distribucion[i] ?? 0) + 1
      }
      return {
        orden: p.orden,
        texto: p.texto,
        tipo: p.tipo,
        visible: true as const,
        n: valores.length,
        promedio: promedio(valores),
        distribucion,
        enps: p.tipo === 'enps' ? enps(valores) : null,
      }
    })
}

export function resultadoDeCorte(e: {
  clave: string
  etiqueta: string
  visible: boolean
  preguntas: readonly PreguntaDeRonda[]
  respuestas: readonly RespuestaPulse[]
  elegibles: number | null
}): ResultadoCorte {
  // Oculto = sin una sola cifra. Ni cuántos respondieron: "grupo menor al mínimo" y nada más.
  if (!e.visible) return { clave: e.clave, etiqueta: e.etiqueta, visible: false }
  const n = respondentes(e.preguntas, e.respuestas)
  return {
    clave: e.clave,
    etiqueta: e.etiqueta,
    visible: true,
    respuestas: n,
    elegibles: e.elegibles,
    tasa: tasaRespuesta(n, e.elegibles),
    preguntas: resumirPreguntas(e.preguntas, e.respuestas),
  }
}

/**
 * Los comentarios abiertos, sin nombre y sin grupo, en orden alfabético: el orden de llegada
 * podría coincidir con el de la participación, y agrupados por persona se leerían juntos.
 */
export function comentariosDe(
  preguntas: readonly PreguntaDeRonda[], respuestas: readonly RespuestaPulse[],
): ComentariosPregunta[] {
  return preguntas
    .filter(p => p.tipo === 'abierta')
    .sort((a, b) => a.orden - b.orden)
    .map(p => ({
      orden: p.orden,
      texto: p.texto,
      comentarios: respuestas
        .filter(r => r.orden_pregunta === p.orden)
        .map(r => (r.texto ?? '').trim())
        .filter(t => t !== '')
        .sort((a, b) => a.localeCompare(b, 'es')),
    }))
}

/**
 * Los resultados de toda la ronda para RRHH: el total y UN solo nivel de corte (el de la ronda,
 * con su umbral y su supresión complementaria), y los comentarios del total.
 * Si el total no alcanza el umbral, nada se muestra.
 */
export function armarResultados(e: {
  preguntas: readonly PreguntaDeRonda[]
  respuestas: readonly RespuestaPulse[]
  corte: CorteResultados
  nombresDepartamento: ReadonlyMap<string, string>
  elegibles: Elegibles
}): ResultadosPulse {
  const totalVisible = alcanzaUmbral(respondentes(e.preguntas, e.respuestas))
  const total = resultadoDeCorte({
    clave: 'total', etiqueta: 'Toda la ronda', visible: totalVisible,
    preguntas: e.preguntas, respuestas: e.respuestas, elegibles: e.elegibles.total,
  })

  // UN solo nivel: con dos publicados a la vez, restar uno de otro despeja grupos menores al umbral.
  const porDepartamento = e.corte === 'departamento'
  const claveDe = (r: RespuestaPulse) => (porDepartamento ? r.departamento_id || SIN_DEPARTAMENTO : claveSede(r.sede))
  const etiquetaDe = (c: string) => porDepartamento
    ? (c === SIN_DEPARTAMENTO ? 'Sin departamento' : (e.nombresDepartamento.get(c) ?? 'Departamento sin nombre'))
    : (c === SIN_SEDE ? 'Sin sede' : c)
  const padron = new Map<string, number>()
  if (porDepartamento) {
    for (const [k, v] of e.elegibles.porDepartamento) padron.set(k, v)
  } else {
    for (const [k, v] of e.elegibles.porSede) padron.set(claveSede(k), (padron.get(claveSede(k)) ?? 0) + v)
  }

  const grupos = new Map<string, RespuestaPulse[]>()
  for (const r of e.respuestas) {
    const k = claveDe(r)
    const g = grupos.get(k)
    if (g) g.push(r)
    else grupos.set(k, [r])
  }
  const visibles = totalVisible
    ? clavesVisibles([...grupos].map(([clave, rs]) => ({ clave, n: respondentes(e.preguntas, rs) })))
    : new Set<string>()
  const cortes: ResultadoCorte[] = [...grupos]
    .filter(([clave]) => visibles.has(clave))
    .map(([clave, rs]) => resultadoDeCorte({
      clave, etiqueta: etiquetaDe(clave), visible: true,
      preguntas: e.preguntas, respuestas: rs, elegibles: padron.get(clave) ?? null,
    }))
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es') || a.clave.localeCompare(b.clave))
  // Los ocultos nunca por nombre: un grupo existe solo si alguien de él respondió, así que "Ventas ·
  // menor al mínimo" diría que la única persona de Ventas respondió. Van juntos en UNA entrada, sin
  // decir cuántos son.
  if (visibles.size < grupos.size) cortes.push({ clave: CLAVE_OTROS, etiqueta: ETIQUETA_OTROS, visible: false })

  return {
    total,
    corte: e.corte,
    cortes,
    comentarios: totalVisible ? comentariosDe(e.preguntas, e.respuestas) : [],
  }
}

/** El único corte que ve una jefatura: su equipo, con el mismo umbral. */
export function armarEquipo(e: {
  preguntas: readonly PreguntaDeRonda[]
  respuestas: readonly RespuestaPulse[]
  elegibles: number
}): ResultadoEquipo {
  const visible = alcanzaUmbral(respondentes(e.preguntas, e.respuestas))
  return {
    equipo: resultadoDeCorte({
      clave: 'equipo', etiqueta: 'Tu equipo', visible,
      preguntas: e.preguntas, respuestas: e.respuestas, elegibles: e.elegibles,
    }),
    comentarios: visible ? comentariosDe(e.preguntas, e.respuestas) : [],
  }
}
