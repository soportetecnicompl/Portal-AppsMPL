import { z } from 'zod'
import {
  MAX_MENSAJE_CONTACTO, MAX_TEXTO_RESPUESTA,
  type EncuestaParaResponder, type PreguntaDeRonda, type RondaParaResponder,
} from './tipos'

/**
 * Lo que entra cuando alguien responde una encuesta Pulse, validado antes de llegar a la base.
 *
 * Módulo PURO. La acción (pulse-actions.ts) parsea con `envioPulseSchema` —una lista blanca: zod
 * descarta cualquier campo que no declare, así que un `employeeId` o una hora colados no pasan—,
 * valida contra las preguntas de la ronda con `validarEnvio` y baraja con `barajar`. La función SQL
 * `rrhh_pulse_responder(p_ronda_id, p_employee_id, p_respuestas jsonb, p_contacto text)` vuelve a
 * validar todo: esto es para dar un mensaje claro, no la única barrera.
 *
 * Sin `.default()` en ningún campo (en zod 4 `.partial()` los conserva y rellenaría campos).
 */
export const envioPulseSchema = z.object({
  rondaId: z.string().uuid('La encuesta no es válida'),
  respuestas: z
    .array(z.object({
      orden: z.number().int().min(1),
      valor: z.number().nullable().optional(),
      texto: z
        .string()
        .max(MAX_TEXTO_RESPUESTA, `Un comentario no puede pasar de ${MAX_TEXTO_RESPUESTA} caracteres`)
        .nullable()
        .optional(),
    }))
    .max(100, 'Demasiadas respuestas'),
  contacto: z.object({
    pedir: z.boolean(),
    mensaje: z.string().max(MAX_MENSAJE_CONTACTO, `El mensaje no puede pasar de ${MAX_MENSAJE_CONTACTO} caracteres`),
  }),
})
export type EnvioPulse = z.infer<typeof envioPulseSchema>

/**
 * Un elemento del jsonb `p_respuestas` de rrhh_pulse_responder: la pregunta (`orden`) y el valor o
 * el texto. El tipo, el grupo (empresa, departamento, sede, jefatura) y todo lo demás los pone el
 * SQL; aquí no viaja quién ni cuándo.
 */
export interface FilaRespuesta {
  orden: number
  valor: number | null
  texto: string | null
}

/** `filas` es `p_respuestas`; `contacto` es `p_contacto` (null = no pidió contacto). */
export type EnvioValidado =
  | { ok: true; filas: FilaRespuesta[]; contacto: string | null }
  | { ok: false; error: string }

const RANGO = { escala: [1, 5], enps: [0, 10] } as const

export function validarEnvio(
  preguntas: readonly PreguntaDeRonda[],
  envio: Pick<EnvioPulse, 'respuestas' | 'contacto'>,
): EnvioValidado {
  const porOrden = new Map(preguntas.map(p => [p.orden, p]))
  const vistas = new Set<number>()
  const filas: FilaRespuesta[] = []

  for (const r of envio.respuestas) {
    if (vistas.has(r.orden)) return { ok: false, error: 'Una pregunta llegó respondida dos veces' }
    vistas.add(r.orden)

    const p = porOrden.get(r.orden)
    // La de contacto no es una respuesta: va aparte, con nombre, y nunca a las respuestas anónimas.
    if (!p || p.tipo === 'contacto') {
      return { ok: false, error: 'Una respuesta no corresponde a ninguna pregunta de la encuesta' }
    }

    if (p.tipo === 'abierta') {
      const texto = (r.texto ?? '').trim()
      if (texto.length > MAX_TEXTO_RESPUESTA) {
        return { ok: false, error: `Un comentario no puede pasar de ${MAX_TEXTO_RESPUESTA} caracteres` }
      }
      if (texto) filas.push({ orden: p.orden, valor: null, texto })
      continue
    }

    const [minimo, maximo] = RANGO[p.tipo]
    const v = r.valor
    if (v === null || v === undefined) continue // la falta la cuenta el chequeo de obligatorias
    if (!Number.isInteger(v) || v < minimo || v > maximo) {
      return { ok: false, error: `"${p.texto}" va de ${minimo} a ${maximo}` }
    }
    filas.push({ orden: p.orden, valor: v, texto: null })
  }

  const faltan = preguntas.filter(
    p => (p.tipo === 'escala' || p.tipo === 'enps') && !filas.some(f => f.orden === p.orden),
  ).length
  if (faltan > 0) {
    return { ok: false, error: `${faltan === 1 ? 'Falta' : 'Faltan'} ${faltan} ${faltan === 1 ? 'pregunta' : 'preguntas'} por responder` }
  }

  if (!envio.contacto.pedir) return { ok: true, filas, contacto: null }

  if (!preguntas.some(p => p.tipo === 'contacto')) {
    return { ok: false, error: 'Esta encuesta no ofrece la opción de contacto' }
  }
  const mensaje = envio.contacto.mensaje.trim()
  if (!mensaje) return { ok: false, error: 'Escribe cómo quieres que te contacten' }
  if (mensaje.length > MAX_MENSAJE_CONTACTO) {
    return { ok: false, error: `El mensaje no puede pasar de ${MAX_MENSAJE_CONTACTO} caracteres` }
  }
  return { ok: true, filas, contacto: mensaje }
}

/**
 * Fisher-Yates sobre una copia. Las filas de una persona se mandan en orden aleatorio para que el
 * orden de la pantalla no quede escrito en la base (la función SQL además inserta con `random()`).
 * `azar` es inyectable para que el test sea determinista.
 */
export function barajar<T>(xs: readonly T[], azar: () => number = Math.random): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1))
    const t = a[i]!
    a[i] = a[j]!
    a[j] = t
  }
  return a
}

/** Lo único que la pantalla necesita de una ronda pendiente. Ni la empresa, ni el corte, ni quién la creó. */
export function paraResponder(r: RondaParaResponder): EncuestaParaResponder {
  return {
    id: r.ronda.id,
    nombre: r.ronda.nombre,
    cierra: r.ronda.cierra ?? '',
    preguntas: r.preguntas.map(p => ({ orden: p.orden, texto: p.texto, tipo: p.tipo })),
  }
}
