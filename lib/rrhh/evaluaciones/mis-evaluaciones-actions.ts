'use server'
import { revalidatePath } from 'next/cache'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { mensajeSinFilas } from '@/lib/empresas/escritura'
import { NOTAS_NO_APLICAN, columnasDeNotas, exigirMiAsignacion, type Fallo } from './mis-evaluaciones-guard'
import { leerMisAsignacionesDelCiclo } from './mis-evaluaciones-server'
import {
  progreso, validarRespuesta, type PreguntaDelCuestionario, type RespuestaDada,
} from './respuestas'

/**
 * Las acciones de QUIEN RESPONDE una evaluación 360: guardar una respuesta, enviar y editar lo enviado.
 *
 * ── Quién y dónde ──
 * Las tres empiezan por `exigirMiAsignacion`: lo habilita SER el evaluador de la asignación (resuelto
 * por el correo de la sesión), nunca un permiso; el ciclo tiene que estar abierto y la firma no la
 * tiene que haber dejado fija (la `equipo` firmada, o la `auto` de quien ya firmó la suya). La empresa y la
 * persona salen SIEMPRE de la sesión: el payload es `unknown`, se lee sin lanzar y solo se toman de
 * él el id de la pregunta, el valor, `sinInfo` y el comentario; cualquier otra clave (`empresa_id`,
 * `evaluador_id`, `asignacion_id`) se ignora.
 *
 * ── Validación ──
 * Cada respuesta se valida contra la copia de la pregunta EN EL CICLO (su versión congelada), no
 * contra el banco vigente. `guardarCambios` valida TODA la lista antes de escribir: una falla no deja
 * nada a medias. Este archivo solo exporta acciones async: el guard y sus constantes viven en
 * `mis-evaluaciones-guard.ts`.
 */

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado<T = object> = ({ ok: true } & T) | Fallo

const YA_ENVIADA: Fallo = { ok: false, error: 'Esta evaluación ya se envió. Para cambiar tus respuestas usa «Editar»' }
const NO_ENVIADA: Fallo = { ok: false, error: 'Solo puedes editar una evaluación que ya enviaste. Termina de responderla y envíala' }
const ENTRADA_INVALIDA: Fallo = { ok: false, error: 'La respuesta no es válida' }
const PREGUNTA_AJENA: Fallo = { ok: false, error: 'Esa pregunta no es de esta evaluación' }
const TABLA = 'rrhh_eval_respuestas'
const CONFLICTO = 'asignacion_id,ciclo_pregunta_id'

interface EntradaRespuesta {
  preguntaId: string
  valor?: unknown
  sinInfo?: unknown
  comentario?: unknown
}

/** Una respuesta del payload, o `null` si no tiene la forma mínima. Nunca lanza. */
function leerEntrada(x: unknown): EntradaRespuesta | null {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return null
  const { preguntaId, valor, sinInfo, comentario } = x as Record<string, unknown>
  if (typeof preguntaId !== 'string' || preguntaId === '') return null
  return { preguntaId, valor, sinInfo, comentario }
}

const aRespuestaDada = (preguntaId: string, r: { valor: number | null; sinInfo: boolean; comentario: string }): RespuestaDada =>
  ({ preguntaId, valor: r.valor, sinInfo: r.sinInfo, comentario: r.comentario })

const filaDe = (asignacionId: string, r: RespuestaDada) => ({
  asignacion_id: asignacionId,
  ciclo_pregunta_id: r.preguntaId,
  valor: r.valor,
  sin_info: r.sinInfo,
  comentario: r.comentario,
  updated_at: new Date().toISOString(),
})

/** Una respuesta vacía no se guarda: un comentario sin texto. */
const esVacia = (p: PreguntaDelCuestionario, r: RespuestaDada) =>
  p.tipo === 'texto' && r.comentario.trim().length === 0

/** El estado de la asignación según la base AHORA (relectura). `null` si no se pudo leer. */
async function estadoActualDe(
  propia: { ambito: Ambito; empresaId: string; yoId: string; ciclo: { id: string }; asignacion: { id: string } },
): Promise<'pendiente' | 'en_curso' | 'enviada' | null> {
  try {
    const mias = await leerMisAsignacionesDelCiclo(propia.ambito, propia.empresaId, propia.yoId, propia.ciclo.id)
    return mias.find(a => a.id === propia.asignacion.id)?.estado ?? null
  } catch (e) {
    console.error('Evaluaciones: no se pudo releer la asignación:', e instanceof Error ? e.message : e)
    return null
  }
}

/**
 * Guarda UNA respuesta (el autoguardado de la pantalla). Valida contra la copia del ciclo, hace upsert
 * por (asignación, pregunta) y, en el primer guardado, pasa la asignación de `pendiente` a `en_curso`.
 */
export async function guardarRespuesta(
  asignacionId: string,
  entrada: unknown,
): Promise<Resultado<{ respondidas: number; total: number }>> {
  const propia = await exigirMiAsignacion(asignacionId, { conRespuestas: true })
  if (!propia.ok) return propia
  if (propia.asignacion.estado === 'enviada') return YA_ENVIADA

  const dato = leerEntrada(entrada)
  if (!dato) return ENTRADA_INVALIDA
  const pregunta = propia.preguntas.find(p => p.id === dato.preguntaId)
  if (!pregunta) return PREGUNTA_AJENA

  const valida = validarRespuesta(pregunta, dato)
  if (!valida.ok) return { ok: false, error: valida.error }
  const nueva = aRespuestaDada(pregunta.id, valida.respuesta)
  const previa = propia.respuestas.find(r => r.preguntaId === pregunta.id)

  const db = clienteConAmbito(propia.ambito)
  // Vaciar un comentario que ya existía sí se guarda (si no, el viejo quedaría); uno vacío que nunca
  // existió no se escribe.
  if (!esVacia(pregunta, nueva) || previa) {
    const error = await db.upsertarDeDerivacion(
      TABLA, propia.empresaId, [filaDe(propia.asignacion.id, nueva)], { onConflict: CONFLICTO },
    )
    if (error) return { ok: false, error: `No se pudo guardar: ${error}` }

    // Un guardado que corre pegado a un envío puede aterrizar en la evaluación ya enviada: es una
    // respuesta del propio dueño, validada, y el ciclo sigue abierto. PostgREST no deja condicionar el
    // upsert al estado de otra tabla, y deshacer a ciegas borraría o revertiría datos que el envío ya
    // contó, así que ante esa carrera NUNCA se borra ni se revierte nada.
    // Solo la primera vez. La condición `estado = pendiente` va en el WHERE: si otro guardado se
    // adelantó, no toca filas y no pasa nada (la respuesta ya quedó guardada).
    if (propia.asignacion.estado === 'pendiente') {
      const pasar = await db.escribir(
        'rrhh_eval_asignaciones', propia.asignacion.id, { estado: 'en_curso' }, 'Tu evaluación', { estado: 'pendiente' },
      )
      if (pasar && pasar !== mensajeSinFilas('Tu evaluación')) {
        console.error('Evaluaciones: no se pudo pasar la asignación a en curso:', pasar)
      }
    }
  }

  const todas = [...propia.respuestas.filter(r => r.preguntaId !== pregunta.id), nueva]
  const p = progreso(propia.preguntas, todas)
  revalidar()
  return { ok: true, respondidas: p.respondidas, total: p.total }
}

/**
 * Envía la evaluación. Exige todas las obligatorias respondidas y marca `enviada` con `enviada_el`
 * condicionando el UPDATE al estado previo: un segundo envío (o un doble clic) no toca filas y se
 * dice con claridad, sin duplicar nada. `pendientes` = cuántas asignaciones suyas siguen sin enviar.
 */
export async function enviarEvaluacion(asignacionId: string): Promise<Resultado<{ pendientes: number }>> {
  const propia = await exigirMiAsignacion(asignacionId, { conRespuestas: true })
  if (!propia.ok) return propia
  const previo = propia.asignacion.estado
  if (previo === 'enviada') return YA_ENVIADA

  const p = progreso(propia.preguntas, propia.respuestas)
  if (p.faltanObligatorias > 0) {
    const n = p.faltanObligatorias
    return {
      ok: false,
      error: n === 1
        ? 'Te falta 1 pregunta obligatoria por responder'
        : `Te faltan ${n} preguntas obligatorias por responder`,
    }
  }

  const db = clienteConAmbito(propia.ambito)
  const enviar = (estadoPrevio: string) => db.escribir(
    'rrhh_eval_asignaciones',
    propia.asignacion.id,
    { estado: 'enviada', enviada_el: new Date().toISOString() },
    'Tu evaluación',
    { estado: estadoPrevio },
  )
  let error = await enviar(previo)
  if (error === mensajeSinFilas('Tu evaluación')) {
    // Cero filas: o ya la enviaron, o el estado cambió de pendiente a en_curso (un guardado). Se relee
    // y solo se dice «ya se envió» si de verdad lo está; si no, se reintenta UNA vez con el estado actual.
    const actual = await estadoActualDe(propia)
    if (actual === 'enviada') return YA_ENVIADA
    if (actual === null) return { ok: false, error: 'No se pudo enviar: no se pudo confirmar el estado. Intenta de nuevo' }
    error = await enviar(actual)
    if (error === mensajeSinFilas('Tu evaluación')) {
      return { ok: false, error: 'No se pudo enviar porque la evaluación cambió mientras tanto. Intenta de nuevo' }
    }
  }
  if (error) return { ok: false, error: `No se pudo enviar: ${error}` }

  // Ya quedó enviada: contar lo que falta no debe convertir el éxito en error.
  let pendientes = 0
  try {
    const mias = await leerMisAsignacionesDelCiclo(propia.ambito, propia.empresaId, propia.yoId, propia.ciclo.id)
    pendientes = mias.filter(a => a.id !== propia.asignacion.id && a.estado !== 'enviada').length
  } catch (e) {
    console.error('Evaluaciones: no se pudieron contar las pendientes:', e instanceof Error ? e.message : e)
  }
  revalidar()
  return { ok: true, pendientes }
}

/** La entrada de `guardarCambios`: la lista sola, o `{ respuestas, notas? }` (notas solo en `equipo`). */
function leerCambios(entrada: unknown): { lista: unknown[]; notas: unknown; conNotas: boolean } | null {
  if (Array.isArray(entrada)) return { lista: entrada, notas: undefined, conNotas: false }
  if (entrada === null || typeof entrada !== 'object') return null
  const { respuestas, notas } = entrada as Record<string, unknown>
  if (!Array.isArray(respuestas)) return null
  return { lista: respuestas, notas, conNotas: notas !== undefined }
}

/**
 * Edita una evaluación YA enviada (con el ciclo abierto y sin firmar). Recibe la lista COMPLETA de
 * respuestas (y, en una `equipo`, opcionalmente las notas de la jefatura): valida todo antes de
 * escribir (todas las obligatorias deben quedar respondidas, y las notas con `validarNotas`), las
 * reemplaza en UN solo upsert, borra, en UN solo borrado acotado por la asignación, las que ya no
 * vienen (comentarios vaciados), y al final guarda las notas en UN UPDATE de la asignación
 * condicionado a `firmada_el is null`. El estado y `enviada_el` no cambian.
 */
export async function guardarCambios(asignacionId: string, entrada: unknown): Promise<Resultado> {
  const propia = await exigirMiAsignacion(asignacionId, { conRespuestas: false })
  if (!propia.ok) return propia
  if (propia.asignacion.estado !== 'enviada') return NO_ENVIADA

  const cambios = leerCambios(entrada)
  if (!cambios) return ENTRADA_INVALIDA
  if (cambios.conNotas && propia.asignacion.tipo !== 'equipo') return NOTAS_NO_APLICAN
  const notas = cambios.conNotas ? columnasDeNotas(cambios.notas) : null
  if (notas && !notas.ok) return notas
  const porPregunta = new Map(propia.preguntas.map(p => [p.id, p]))
  const vistas = new Set<string>()
  const finales: RespuestaDada[] = []

  // 1. Validar TODA la lista: nada se escribe hasta que todas pasen.
  for (const x of cambios.lista) {
    const dato = leerEntrada(x)
    if (!dato) return ENTRADA_INVALIDA
    const pregunta = porPregunta.get(dato.preguntaId)
    if (!pregunta) return PREGUNTA_AJENA
    if (vistas.has(pregunta.id)) return { ok: false, error: 'Hay una pregunta repetida en tus respuestas' }
    vistas.add(pregunta.id)
    const valida = validarRespuesta(pregunta, dato)
    if (!valida.ok) return { ok: false, error: valida.error }
    const r = aRespuestaDada(pregunta.id, valida.respuesta)
    if (!esVacia(pregunta, r)) finales.push(r)
  }

  const p = progreso(propia.preguntas, finales)
  if (p.faltanObligatorias > 0) {
    const n = p.faltanObligatorias
    return {
      ok: false,
      error: n === 1
        ? 'Te falta 1 pregunta obligatoria por responder'
        : `Te faltan ${n} preguntas obligatorias por responder`,
    }
  }

  // 2. Un solo upsert con todo lo que queda, y después un solo borrado de lo que ya no viene. En ese
  // orden: si el borrado fallara, sobra un comentario viejo, pero nunca se pierde lo nuevo.
  const db = clienteConAmbito(propia.ambito)
  const errUpsert = await db.upsertarDeDerivacion(
    TABLA, propia.empresaId, finales.map(r => filaDe(propia.asignacion.id, r)), { onConflict: CONFLICTO },
  )
  if (errUpsert) return { ok: false, error: `No se pudieron guardar los cambios: ${errUpsert}` }

  const errBorrado = await db.borrarDonde(
    TABLA,
    { asignacion_id: propia.asignacion.id },
    { columna: 'ciclo_pregunta_id', valores: finales.map(r => r.preguntaId) },
  )
  if (errBorrado) {
    return { ok: false, error: `Se guardaron tus respuestas, pero no se pudieron quitar las vaciadas: ${errBorrado}. Vuelve a guardar` }
  }

  // 3. Las notas, después de las respuestas y en un solo UPDATE condicionado a que no se haya firmado.
  if (notas && Object.keys(notas.cambios).length > 0) {
    const errNotas = await db.escribir(
      'rrhh_eval_asignaciones', propia.asignacion.id, notas.cambios, 'Tu evaluación',
      { tipo: 'equipo', evaluador_id: propia.yoId, firmada_el: null },
    )
    if (errNotas === mensajeSinFilas('Tu evaluación')) {
      return { ok: false, error: 'Se guardaron tus respuestas, pero no el comentario ni el plan de acción: la evaluación ya se firmó' }
    }
    if (errNotas) {
      return { ok: false, error: `Se guardaron tus respuestas, pero no se pudieron guardar el comentario y el plan de acción: ${errNotas}. Vuelve a guardar` }
    }
  }

  revalidar()
  return { ok: true }
}
