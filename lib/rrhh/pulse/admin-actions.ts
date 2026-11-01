'use server'
import { revalidatePath } from 'next/cache'
import { fechaEnHonduras } from '@/lib/fechas'
import { ambitoUna } from '@/lib/empresas/ambito'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { ErrorRrhh, requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { puedeAdministrarPulse } from '@/lib/rrhh/permissions'
import {
  actualizarRondaEn, cambiarActivoPregunta, cambiarEstadoRondaEn, crearRondaEn, eliminarRondaEn,
  getPreguntasCatalogo, getRondaConPreguntas, guardarPreguntaEn, mezclarRondaEn,
} from './admin-server'
import { unificarCategoria } from './categorias'
import { marcarContactoAtendido } from './resultados-server'
import {
  copiarPreguntas, copiarPreguntasDeRonda, datosParaDuplicar, preguntaSchema, puede, puedeCambiarCorte,
  rondaEdicionSchema, rondaSchema, transicionPermitida, validarParaAbrir,
} from './rondas'

/**
 * Administrar el Pulse: el catálogo de preguntas y las rondas.
 *
 * ── Quién ──
 * Solo `puedeAdministrarPulse` (admin_rrhh y analista_rrhh). Cada acción empieza por
 * `exigirAdministrador()` —lo fija un test que lee este archivo— y no por el layout: una Server
 * Action es un endpoint público, la llame o no la pantalla. Los motivos del guard se traducen uno
 * por uno; cualquier otro error (base en pausa, red) se relanza para no disfrazarlo de permiso.
 *
 * ── Qué no se puede ──
 * Crear o duplicar en el consolidado (no hay empresa que elegir), reabrir una cerrada, devolver a
 * borrador una publicada, editar o eliminar una que no está en borrador, cambiar el corte de una
 * publicada, abrir una sin fechas o sin una pregunta de escala o eNPS. Toda transición pasa por
 * `transicionPermitida`: la base no impide cerrada→abierta, esa regla vive solo acá.
 *
 * ── Cerrar es cerrar y mezclar ──
 * Tras el cierre se llama a `rrhh_pulse_mezclar`. Si la mezcla falla, el cierre NO se deshace: se
 * devuelve `{ ok: true, aviso }`. Volver a cerrar una cerrada sin mezclar solo reintenta la mezcla.
 *
 * Los ids que llegan del cliente se validan como uuid y se buscan DENTRO del ámbito: una ronda de
 * otra empresa es "no existe". Este archivo solo exporta acciones async: los helpers son internos o
 * viven en admin-server.ts y rondas.ts.
 */

const RUTA = '/portales/rrhh'
type Fallo = { ok: false; error: string }
type Resultado<T = object> = ({ ok: true } & T) | Fallo
const SIN_PERMISO: Fallo = { ok: false, error: 'Solo RRHH administra el Pulse' }
const EN_CONSOLIDADO: Fallo = {
  ok: false,
  error: 'Elige una empresa antes de crear una ronda: en el consolidado no se crea nada',
}
const RONDA_INVALIDA: Fallo = { ok: false, error: 'La ronda no es válida' }
const RONDA_INEXISTENTE: Fallo = { ok: false, error: 'Esa ronda no existe' }
const PREGUNTA_INVALIDA: Fallo = { ok: false, error: 'La pregunta no es válida' }
const AVISO_SIN_MEZCLA = 'La encuesta se cerró, pero las respuestas aún no se mezclaron: usa «Reintentar mezcla» en la lista de rondas'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function exigirAdministrador(): Promise<{ ok: true; ctx: ContextoRrhh } | Fallo> {
  let ctx: ContextoRrhh
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    if (!(e instanceof ErrorRrhh)) throw e
    switch (e.motivo) {
      case 'no_autenticado':
        return { ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' }
      case 'sin_acceso':
        return SIN_PERMISO
      case 'sin_vinculo':
        return { ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' }
      case 'padron_excedido':
      case 'sin_empresas':
        return { ok: false, error: 'No se pudo comprobar tu acceso, inténtalo de nuevo' }
      default: {
        const _exhaustivo: never = e.motivo
        return _exhaustivo
      }
    }
  }
  return puedeAdministrarPulse(ctx.perms.role) ? { ok: true, ctx } : SIN_PERMISO
}

/** Solo se muestran los mensajes escritos en los esquemas; los de zod por defecto (en inglés) no. */
function primerError(e: { issues: { message: string }[] }): string {
  const msg = e.issues[0]?.message ?? ''
  return !msg || ZOD_EN_INGLES.test(msg) ? 'Los datos no son válidos' : msg
}
const ZOD_EN_INGLES = /^(Invalid|Expected|Too (big|small)|Unrecognized|Required)/

/**
 * El departamento tiene que ser de la empresa de la RONDA, no de cualquiera del ámbito: en el
 * consolidado el ámbito alcanza a todas, y una ronda de MPL dirigida a un departamento de AISA no
 * le llegaría a nadie.
 */
async function errorDeDestino(empresaId: string, departamentoId: string | null): Promise<string | null> {
  if (departamentoId === null) return null
  const departamentos = await getDepartamentos(ambitoUna(empresaId))
  return departamentos.some(d => d.id === departamentoId) ? null : 'Ese departamento no es de esta empresa'
}

export async function guardarPreguntaPulse(id: string | null, entrada: unknown): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (id !== null && (typeof id !== 'string' || !UUID.test(id))) return PREGUNTA_INVALIDA
  const p = preguntaSchema.safeParse(entrada)
  if (!p.success) return { ok: false, error: primerError(p.error) }
  // "por sede" se guarda como el "Por sede" que ya existe. La categoría de la misma pregunta no
  // cuenta: así se puede corregir cómo está escrita.
  const otras = (await getPreguntasCatalogo()).filter(q => q.id !== id).map(q => q.categoria)
  const categoria = unificarCategoria(p.data.categoria, otras)
  const error = await guardarPreguntaEn(id, { ...p.data, categoria })
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function activarPreguntaPulse(id: string, activo: boolean): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (typeof id !== 'string' || !UUID.test(id)) return PREGUNTA_INVALIDA
  // Lo que llega a una Server Action no está tipado: un 'true' en texto no se convierte en false.
  if (typeof activo !== 'boolean') return { ok: false, error: 'El estado de la pregunta no es válido' }
  const error = await cambiarActivoPregunta(id, activo)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function crearRonda(entrada: unknown): Promise<Resultado<{ id: string }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (ctx.ambito.tipo === 'varias') return EN_CONSOLIDADO
  const p = rondaSchema.safeParse(entrada)
  if (!p.success) return { ok: false, error: primerError(p.error) }
  const destino = await errorDeDestino(ctx.ambito.empresaId, p.data.departamentoId)
  if (destino) return { ok: false, error: destino }
  const copia = copiarPreguntas(await getPreguntasCatalogo(), p.data.preguntaIds)
  if (!copia.ok) return copia
  const r = await crearRondaEn(ctx.ambito, p.data, copia.filas, ctx.email)
  if (!r.ok) return r
  revalidatePath(RUTA, 'layout')
  return { ok: true, id: r.id }
}

export async function editarRonda(id: string, entrada: unknown): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (typeof id !== 'string' || !UUID.test(id)) return RONDA_INVALIDA
  const p = rondaEdicionSchema.safeParse(entrada)
  if (!p.success) return { ok: false, error: primerError(p.error) }
  const actual = await getRondaConPreguntas(ctx.ambito, id)
  if (!actual) return RONDA_INEXISTENTE
  // Antes que el "solo borrador": el mensaje dice exactamente qué no se puede.
  if (p.data.corte !== actual.ronda.corte && !puedeCambiarCorte(actual.ronda.estado)) {
    return { ok: false, error: 'El corte de una encuesta no se cambia una vez publicada' }
  }
  if (!puede(actual.ronda.estado, 'editar')) return { ok: false, error: 'Solo se edita una ronda en borrador' }
  const destino = await errorDeDestino(actual.ronda.empresa_id, p.data.departamentoId)
  if (destino) return { ok: false, error: destino }
  const error = await actualizarRondaEn(ctx.ambito, id, p.data)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function duplicarRonda(id: string): Promise<Resultado<{ id: string }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (typeof id !== 'string' || !UUID.test(id)) return RONDA_INVALIDA
  if (ctx.ambito.tipo === 'varias') return EN_CONSOLIDADO
  const actual = await getRondaConPreguntas(ctx.ambito, id)
  if (!actual) return RONDA_INEXISTENTE
  // Las preguntas CONGELADAS de la ronda, no las del catálogo: duplicar repite la encuesta que se
  // hizo, aunque el catálogo haya cambiado o desactivado esas preguntas después. Nada de respuestas,
  // participación ni mezcla: la copia es un borrador nuevo.
  const copia = copiarPreguntasDeRonda(actual.preguntas)
  if (!copia.ok) return { ok: false, error: copia.error }
  const r = await crearRondaEn(ctx.ambito, datosParaDuplicar(actual.ronda), copia.filas, ctx.email)
  if (!r.ok) return r
  revalidatePath(RUTA, 'layout')
  return { ok: true, id: r.id }
}

export async function abrirRonda(id: string): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (typeof id !== 'string' || !UUID.test(id)) return RONDA_INVALIDA
  const actual = await getRondaConPreguntas(ctx.ambito, id)
  if (!actual) return RONDA_INEXISTENTE
  const { ronda } = actual
  if (!puede(ronda.estado, 'abrir') || !transicionPermitida(ronda.estado, 'abierta')) {
    return { ok: false, error: 'Solo se abre una ronda en borrador' }
  }
  const valida = validarParaAbrir(ronda, actual.preguntas, fechaEnHonduras())
  if (!valida.ok) return valida
  // El destino se vuelve a comprobar: el departamento pudo desactivarse desde que se eligió, y una
  // ronda abierta a un departamento que ya no existe no le llega a nadie.
  const destino = await errorDeDestino(ronda.empresa_id, ronda.departamento_id)
  if (destino) return { ok: false, error: destino }
  const error = await cambiarEstadoRondaEn(ctx.ambito, id, ronda.estado, 'abierta')
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function cerrarRonda(id: string): Promise<Resultado<{ aviso?: string }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (typeof id !== 'string' || !UUID.test(id)) return RONDA_INVALIDA
  const actual = await getRondaConPreguntas(ctx.ambito, id)
  if (!actual) return RONDA_INEXISTENTE
  const { ronda } = actual

  // Ya cerrada: cerrar de nuevo es idempotente y solo reintenta la mezcla que haya quedado pendiente.
  if (ronda.estado === 'cerrada') {
    if (ronda.mezclada_el !== null) return { ok: true }
    const error = await mezclarRondaEn(ronda.id)
    if (error) return { ok: false, error }
    revalidatePath(RUTA, 'layout')
    return { ok: true }
  }

  if (!puede(ronda.estado, 'cerrar') || !transicionPermitida(ronda.estado, 'cerrada')) {
    return { ok: false, error: 'Solo se cierra una ronda abierta' }
  }
  const error = await cambiarEstadoRondaEn(ctx.ambito, id, ronda.estado, 'cerrada')
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  // El cierre ya está escrito: si la mezcla falla, no se deshace ni se lanza; se avisa.
  const errorMezcla = await mezclarRondaEn(ronda.id)
  return errorMezcla ? { ok: true, aviso: AVISO_SIN_MEZCLA } : { ok: true }
}

export async function eliminarRonda(id: string): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (typeof id !== 'string' || !UUID.test(id)) return RONDA_INVALIDA
  const actual = await getRondaConPreguntas(ctx.ambito, id)
  if (!actual) return RONDA_INEXISTENTE
  if (!puede(actual.ronda.estado, 'eliminar')) {
    return { ok: false, error: 'Solo se elimina una ronda en borrador: una abierta o cerrada pudo tener respuestas' }
  }
  const error = await eliminarRondaEn(ctx.ambito, id)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

/** La bandeja de contactos: solo una solicitud de una ronda de la empresa del ámbito. */
export async function atenderContactoPulse(id: string): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  const { ctx } = g
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, error: 'La solicitud no es válida' }
  const error = await marcarContactoAtendido(ctx.ambito, id, ctx.email)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}
