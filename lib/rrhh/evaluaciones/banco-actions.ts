'use server'
import { revalidatePath } from 'next/cache'
import type { Ambito } from '@/lib/empresas/ambito'
import { ErrorRrhh, requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { puedeAdministrarEvaluaciones } from '@/lib/rrhh/permissions'
import {
  actualizarPreguntaEn, borrarVersionEn, cambiarActivoPreguntaEn, cambiarActivoSeccion,
  crearPreguntaEn, crearSeccionEn, crearVersionEn, getPreguntas, getSecciones, getVersiones,
  intercambiarOrden, MENSAJE_SECCION_REPETIDA, renombrarSeccionEn, versionesVigentes, versionUsadaPorCiclo,
  type FilaVersion,
} from './banco-server'
import { validarPregunta, type EntradaPregunta, type TipoRespuesta } from './dominio'

/**
 * Administrar el banco de preguntas de las evaluaciones 360: secciones y preguntas.
 *
 * ── Quién y dónde ──
 * Solo `puedeAdministrarEvaluaciones` (admin_rrhh). Cada acción empieza por `exigirAdministrador()`
 * —lo fija un test que lee este archivo— y por una empresa única: en el consolidado no hay empresa
 * que elegir y nada se escribe. La empresa de toda escritura sale del ámbito, nunca de la entrada;
 * una sección o pregunta de otra empresa es "no existe". Los motivos del guard se traducen uno por
 * uno; cualquier otro error (base en pausa, red) se relanza para no disfrazarlo de permiso.
 *
 * ── Versiones ──
 * Texto, redacción alternativa, tipo, niveles, obligatoria y «sin información» son el CONTENIDO y
 * viven en la versión. Un cambio de contenido SIEMPRE inserta la N+1 primero; después, si ningún ciclo
 * copió la N, se retira (la pregunta queda con una sola versión); si alguno la copió, se queda intacta
 * (lo ya respondido sigue siendo lo que se preguntó). Nunca se reescribe una versión en el lugar: un
 * ciclo que se abra a mitad de camino copiaría la N+1, y si copió la N la llave foránea impide borrarla. Sección, orden, a quién aplica y activo viven en la pregunta y no versionan.
 *
 * `entrada` llega de un cliente sin tipar: se convierte a la forma de `EntradaPregunta` ANTES de
 * `validarPregunta`, que lanza con niveles que no son lista o textos que no son texto.
 *
 * Este archivo solo exporta acciones async: los tipos y helpers viven en banco-server.ts.
 */

const RUTA = '/portales/rrhh'
type Fallo = { ok: false; error: string }
type Resultado<T = object> = ({ ok: true } & T) | Fallo
const SIN_PERMISO: Fallo = { ok: false, error: 'Solo RRHH administra las evaluaciones' }
const EN_CONSOLIDADO: Fallo = {
  ok: false,
  error: 'Elige una empresa: en el consolidado no se edita el banco de preguntas',
}
const SECCION_INEXISTENTE: Fallo = { ok: false, error: 'Esa sección no existe' }
const PREGUNTA_INEXISTENTE: Fallo = { ok: false, error: 'Esa pregunta no existe' }
const SECCION_INVALIDA: Fallo = { ok: false, error: 'La sección no es válida' }
const PREGUNTA_INVALIDA: Fallo = { ok: false, error: 'La pregunta no es válida' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NOMBRE_MAX = 80
const TIPOS: readonly TipoRespuesta[] = ['niveles', 'escala5', 'texto']

async function exigirAdministrador(): Promise<{ ok: true; ctx: ContextoRrhh; ambito: Ambito } | Fallo> {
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
  if (!puedeAdministrarEvaluaciones(ctx.perms.role)) return SIN_PERMISO
  if (ctx.ambito.tipo === 'varias') return EN_CONSOLIDADO
  return { ok: true, ctx, ambito: ctx.ambito }
}

const esId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id)

/** Sin tildes ni mayúsculas ni espacios de más: la misma idea que `rrhh_normalizar_nombre` en la base. */
function normalizar(nombre: string): string {
  return nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Un texto que puede faltar: lo ausente es '', y un número o similar se vuelve texto. */
function comoTexto(v: unknown): string {
  return v === undefined || v === null ? '' : typeof v === 'string' ? v : String(v)
}

/**
 * La entrada sin tipar a la forma que pide `validarPregunta`. Los niveles tienen que ser una lista
 * de textos (o faltar); cualquier otra cosa es entrada inválida, no un caso para el dominio.
 */
function leerEntrada(entrada: unknown): { ok: true; valor: EntradaPregunta } | Fallo {
  if (typeof entrada !== 'object' || entrada === null || Array.isArray(entrada)) return PREGUNTA_INVALIDA
  const e = entrada as Record<string, unknown>
  if (!esId(e.seccionId)) return { ok: false, error: 'Elige la sección de la pregunta' }
  if (typeof e.tipo !== 'string' || !TIPOS.includes(e.tipo as TipoRespuesta)) {
    return { ok: false, error: 'Elige el tipo de respuesta de la pregunta' }
  }
  const tipo = e.tipo as TipoRespuesta
  const nivelesCrudos = e.niveles === undefined ? [] : e.niveles
  if (!Array.isArray(nivelesCrudos) || nivelesCrudos.some(n => typeof n !== 'string')) {
    return { ok: false, error: 'Los niveles de respuesta no son válidos' }
  }
  return {
    ok: true,
    valor: {
      seccionId: e.seccionId,
      texto: comoTexto(e.texto),
      textoOtro: comoTexto(e.textoOtro),
      tipo,
      niveles: nivelesCrudos as string[],
      obligatoria: e.obligatoria === true,
      // «Sin información» no aplica a texto libre: se descarta en vez de rechazar el formulario.
      permiteSinInfo: tipo === 'texto' ? false : e.permiteSinInfo === true,
      aplicaAuto: e.aplicaAuto === true,
      aplicaLider: e.aplicaLider === true,
      aplicaEquipo: e.aplicaEquipo === true,
    },
  }
}

const contenidoIgual = (v: FilaVersion, e: EntradaPregunta) =>
  v.texto === e.texto && v.texto_otro === e.textoOtro && v.tipo === e.tipo &&
  v.obligatoria === e.obligatoria && v.permite_sin_info === e.permiteSinInfo &&
  JSON.stringify(v.niveles) === JSON.stringify(e.niveles)

export async function guardarSeccion(id: string | null, entrada: { nombre: string }): Promise<Resultado<{ id: string }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (id !== null && !esId(id)) return SECCION_INVALIDA
  const nombre = comoTexto((entrada as { nombre?: unknown } | null)?.nombre).trim()
  if (!nombre) return { ok: false, error: 'Escribe el nombre de la sección' }
  if (nombre.length > NOMBRE_MAX) return { ok: false, error: `El nombre no puede pasar de ${NOMBRE_MAX} caracteres` }

  const secciones = await getSecciones(g.ambito)
  if (id !== null && !secciones.some(s => s.id === id)) return SECCION_INEXISTENTE
  if (secciones.some(s => s.id !== id && normalizar(s.nombre) === normalizar(nombre))) {
    return { ok: false, error: MENSAJE_SECCION_REPETIDA }
  }

  if (id === null) {
    const orden = secciones.reduce((max, s) => Math.max(max, s.orden), 0) + 1
    const r = await crearSeccionEn(g.ambito, nombre, orden)
    if (!r.ok) return r
    revalidatePath(RUTA, 'layout')
    return { ok: true, id: r.id }
  }
  const error = await renombrarSeccionEn(g.ambito, id, nombre)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true, id }
}

export async function activarSeccion(id: string, activo: boolean): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (!esId(id)) return SECCION_INVALIDA
  // Lo que llega a una Server Action no está tipado: un 'true' en texto no se convierte en false.
  if (typeof activo !== 'boolean') return { ok: false, error: 'El estado de la sección no es válido' }
  const error = await cambiarActivoSeccion(g.ambito, id, activo)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function guardarPreguntaBanco(id: string | null, entrada: unknown): Promise<Resultado<{ id: string }>> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (id !== null && !esId(id)) return PREGUNTA_INVALIDA
  const leida = leerEntrada(entrada)
  if (!leida.ok) return leida
  const v = validarPregunta(leida.valor)
  if (!v.ok) return { ok: false, error: v.error }
  const e = v.valor

  // La sección tiene que ser de la empresa del ámbito, también cuando la pregunta ya existe.
  const secciones = await getSecciones(g.ambito)
  if (!secciones.some(s => s.id === e.seccionId)) return SECCION_INEXISTENTE

  const preguntas = await getPreguntas(g.ambito)
  const alFinalDe = (seccionId: string) =>
    preguntas.filter(p => p.seccion_id === seccionId).reduce((max, p) => Math.max(max, p.orden), 0) + 1
  const contenido = {
    texto: e.texto, textoOtro: e.textoOtro, tipo: e.tipo, niveles: e.niveles,
    obligatoria: e.obligatoria, permiteSinInfo: e.permiteSinInfo,
  }

  if (id === null) {
    const r = await crearPreguntaEn(g.ambito, {
      seccionId: e.seccionId, orden: alFinalDe(e.seccionId),
      aplicaAuto: e.aplicaAuto, aplicaLider: e.aplicaLider, aplicaEquipo: e.aplicaEquipo,
    }, contenido)
    if (!r.ok) return r
    revalidatePath(RUTA, 'layout')
    return { ok: true, id: r.id }
  }

  const actual = preguntas.find(p => p.id === id)
  if (!actual) return PREGUNTA_INEXISTENTE
  const vigente = versionesVigentes(await getVersiones(g.ambito, id)).get(id)
  if (!vigente) return PREGUNTA_INEXISTENTE

  // 1. Lo que vive en la pregunta (nunca versiona). Cambiar de sección la manda al final de la nueva.
  const cambioDePregunta = actual.seccion_id !== e.seccionId || actual.aplica_auto !== e.aplicaAuto ||
    actual.aplica_lider !== e.aplicaLider || actual.aplica_equipo !== e.aplicaEquipo
  // 2. El contenido: nueva versión solo si un ciclo ya copió la vigente.
  const cambioDeContenido = !contenidoIgual(vigente, e)

  if (cambioDeContenido) {
    // Insertar primero: desde aquí cualquier ciclo que se abra copia la N+1 (la mayor). Después se
    // mira si la N ya la usó un ciclo; si no, se retira. Editar la N en el lugar tenía una carrera:
    // un ciclo que la copiara entre la comprobación y la escritura vería el texto cambiado.
    const error = await crearVersionEn(g.ambito, actual.empresa_id, id, vigente.version + 1, contenido)
    if (error) return { ok: false, error }
    // Si la lectura falla lanza: nunca se toma un error como "sin uso".
    if (!(await versionUsadaPorCiclo(g.ambito, vigente.id))) {
      // Si un ciclo la copió justo ahora, la llave foránea lo impide y la N se queda: está bien.
      const borrado = await borrarVersionEn(g.ambito, vigente.id)
      if (borrado.error) console.error('Evaluaciones: no se pudo retirar la versión anterior sin uso')
    }
  }
  if (cambioDePregunta) {
    const error = await actualizarPreguntaEn(g.ambito, id, {
      seccionId: e.seccionId,
      orden: actual.seccion_id === e.seccionId ? actual.orden : alFinalDe(e.seccionId),
      aplicaAuto: e.aplicaAuto, aplicaLider: e.aplicaLider, aplicaEquipo: e.aplicaEquipo,
    })
    if (error) return { ok: false, error }
  }
  if (cambioDeContenido || cambioDePregunta) revalidatePath(RUTA, 'layout')
  return { ok: true, id }
}

export async function activarPreguntaBanco(id: string, activo: boolean): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (!esId(id)) return PREGUNTA_INVALIDA
  if (typeof activo !== 'boolean') return { ok: false, error: 'El estado de la pregunta no es válido' }
  const error = await cambiarActivoPreguntaEn(g.ambito, id, activo)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function moverPreguntaBanco(id: string, direccion: 'arriba' | 'abajo'): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (!esId(id)) return PREGUNTA_INVALIDA
  if (direccion !== 'arriba' && direccion !== 'abajo') return { ok: false, error: 'La dirección no es válida' }
  const preguntas = await getPreguntas(g.ambito)
  const esta = preguntas.find(p => p.id === id)
  if (!esta) return PREGUNTA_INEXISTENTE
  const error = await intercambiarOrden(
    g.ambito, 'rrhh_eval_preguntas', 'Esa pregunta',
    preguntas.filter(p => p.seccion_id === esta.seccion_id), id, direccion,
  )
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function moverSeccionBanco(id: string, direccion: 'arriba' | 'abajo'): Promise<Resultado> {
  const g = await exigirAdministrador()
  if (!g.ok) return g
  if (!esId(id)) return SECCION_INVALIDA
  if (direccion !== 'arriba' && direccion !== 'abajo') return { ok: false, error: 'La dirección no es válida' }
  const secciones = await getSecciones(g.ambito)
  if (!secciones.some(s => s.id === id)) return SECCION_INEXISTENTE
  const error = await intercambiarOrden(g.ambito, 'rrhh_eval_secciones', 'Esa sección', secciones, id, direccion)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}
