import 'server-only'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import type { TipoRespuesta } from './dominio'

/**
 * El IO del banco de preguntas de las evaluaciones 360: secciones, preguntas y versiones.
 *
 * Las seis tablas de evaluaciones llevan `empresa_id` y se leen y escriben SOLO con
 * `clienteConAmbito`. No decide quién puede: eso lo hace banco-actions.ts antes de llamar. Las
 * escrituras devuelven el mensaje de error (ya en limpio, para mostrarlo) o null.
 *
 * ── Doble cerrojo ──
 * Cada lectura pide el ámbito a la base Y vuelve a filtrar en memoria con `alcanzaAEmpresa`.
 *
 * ── Versión vigente ──
 * La vigente de una pregunta es la de mayor `version`. Una versión que algún ciclo ya copió
 * (`rrhh_eval_ciclo_preguntas.version_id`) no se edita nunca: se crea la siguiente.
 *
 * ── Consola ──
 * Solo se registra el mensaje de la base, nunca ids ni textos de preguntas.
 */

export interface PreguntaDelBanco {
  id: string
  seccionId: string
  orden: number
  activo: boolean
  aplicaAuto: boolean
  aplicaLider: boolean
  aplicaEquipo: boolean
  versionId: string
  version: number
  texto: string
  textoOtro: string
  tipo: TipoRespuesta
  niveles: string[]
  obligatoria: boolean
  permiteSinInfo: boolean
}

export interface SeccionDelBanco {
  id: string
  nombre: string
  orden: number
  activo: boolean
  preguntas: PreguntaDelBanco[]
}

export interface FilaSeccion {
  id: string
  empresa_id: string
  nombre: string
  orden: number
  activo: boolean
}

export interface FilaPregunta {
  id: string
  empresa_id: string
  seccion_id: string
  orden: number
  activo: boolean
  aplica_auto: boolean
  aplica_lider: boolean
  aplica_equipo: boolean
}

export interface FilaVersion {
  id: string
  empresa_id: string
  pregunta_id: string
  version: number
  texto: string
  texto_otro: string
  tipo: TipoRespuesta
  niveles: string[]
  obligatoria: boolean
  permite_sin_info: boolean
}

const COLUMNAS_SECCION = 'id, empresa_id, nombre, orden, activo'
const COLUMNAS_PREGUNTA = 'id, empresa_id, seccion_id, orden, activo, aplica_auto, aplica_lider, aplica_equipo'
const COLUMNAS_VERSION = 'id, empresa_id, pregunta_id, version, texto, texto_otro, tipo, niveles, obligatoria, permite_sin_info'

export const ERROR_GENERICO_BANCO = 'No se pudo guardar. Inténtalo de nuevo en un momento.'
export const MENSAJE_SECCION_REPETIDA = 'Ya existe una sección con ese nombre'

const porOrden = <T extends { orden: number; id: string }>(a: T, b: T) =>
  a.orden - b.orden || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// ── Lecturas ─────────────────────────────────────────────────────────────────────

export async function getSecciones(ambito: Ambito): Promise<FilaSeccion[]> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_eval_secciones', COLUMNAS_SECCION)
    .order('orden')
  if (error) throw new Error(`No se pudieron leer las secciones del banco: ${error.message}`)
  return ((data ?? []) as FilaSeccion[]).filter(s => alcanzaAEmpresa(ambito, s.empresa_id)).sort(porOrden)
}

export async function getPreguntas(ambito: Ambito): Promise<FilaPregunta[]> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_eval_preguntas', COLUMNAS_PREGUNTA)
    .order('orden')
  if (error) throw new Error(`No se pudieron leer las preguntas del banco: ${error.message}`)
  return ((data ?? []) as FilaPregunta[]).filter(p => alcanzaAEmpresa(ambito, p.empresa_id)).sort(porOrden)
}

/** Todas las versiones del ámbito, o solo las de una pregunta. */
export async function getVersiones(ambito: Ambito, preguntaId?: string): Promise<FilaVersion[]> {
  let q = clienteConAmbito(ambito).tabla('rrhh_eval_pregunta_versiones', COLUMNAS_VERSION)
  if (preguntaId !== undefined) q = q.eq('pregunta_id', preguntaId)
  const { data, error } = await q.order('version', { ascending: false })
  if (error) throw new Error(`No se pudieron leer las versiones de las preguntas: ${error.message}`)
  return ((data ?? []) as FilaVersion[]).filter(
    v => alcanzaAEmpresa(ambito, v.empresa_id) && (preguntaId === undefined || v.pregunta_id === preguntaId),
  )
}

/** ¿Algún ciclo ya copió esta versión? Si sí, no se edita: se crea la siguiente. */
export async function versionUsadaPorCiclo(ambito: Ambito, versionId: string): Promise<boolean> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_eval_ciclo_preguntas', 'id, version_id')
    .eq('version_id', versionId)
    .limit(1)
  if (error) throw new Error(`No se pudo comprobar si la pregunta está en un ciclo: ${error.message}`)
  return ((data ?? []) as { version_id: string }[]).some(f => f.version_id === versionId)
}

/** La versión de mayor número de cada pregunta. */
export function versionesVigentes(versiones: readonly FilaVersion[]): Map<string, FilaVersion> {
  const vigentes = new Map<string, FilaVersion>()
  for (const v of versiones) {
    const actual = vigentes.get(v.pregunta_id)
    if (!actual || v.version > actual.version) vigentes.set(v.pregunta_id, v)
  }
  return vigentes
}

/** El banco completo: secciones por orden, cada una con sus preguntas por orden y su versión vigente. */
export async function getBanco(ambito: Ambito): Promise<SeccionDelBanco[]> {
  const [secciones, preguntas, versiones] = await Promise.all([
    getSecciones(ambito), getPreguntas(ambito), getVersiones(ambito),
  ])
  const vigentes = versionesVigentes(versiones)

  const completas: PreguntaDelBanco[] = []
  for (const p of preguntas) {
    const v = vigentes.get(p.id)
    // Una pregunta sin versión no se puede mostrar ni editar: se omite en vez de inventar texto.
    if (!v) continue
    completas.push({
      id: p.id,
      seccionId: p.seccion_id,
      orden: p.orden,
      activo: p.activo,
      aplicaAuto: p.aplica_auto,
      aplicaLider: p.aplica_lider,
      aplicaEquipo: p.aplica_equipo,
      versionId: v.id,
      version: v.version,
      texto: v.texto,
      textoOtro: v.texto_otro,
      tipo: v.tipo,
      niveles: Array.isArray(v.niveles) ? v.niveles : [],
      obligatoria: v.obligatoria,
      permiteSinInfo: v.permite_sin_info,
    })
  }
  return secciones.map(s => ({
    id: s.id,
    nombre: s.nombre,
    orden: s.orden,
    activo: s.activo,
    preguntas: completas.filter(p => p.seccionId === s.id).sort(porOrden),
  }))
}

// ── Escrituras ───────────────────────────────────────────────────────────────────

function traducir(mensaje: string): string {
  if (mensaje.includes('rrhh_eval_secciones_nombre_uq')) return MENSAJE_SECCION_REPETIDA
  console.error('Evaluaciones: una escritura del banco falló:', mensaje)
  return ERROR_GENERICO_BANCO
}

type Alta = { ok: true; id: string } | { ok: false; error: string }

/** Una sección al final de las de la empresa del ámbito. */
export async function crearSeccionEn(ambito: Ambito, nombre: string, orden: number): Promise<Alta> {
  const r = await clienteConAmbito(ambito).insertar('rrhh_eval_secciones', { nombre, orden })
  if (r.error) return { ok: false, error: traducir(r.error) }
  const id = (r.data[0] as { id?: string } | undefined)?.id
  return id ? { ok: true, id } : { ok: false, error: ERROR_GENERICO_BANCO }
}

export async function renombrarSeccionEn(ambito: Ambito, id: string, nombre: string): Promise<string | null> {
  const e = await clienteConAmbito(ambito).escribir('rrhh_eval_secciones', id, { nombre }, 'Esa sección')
  return e === null ? null : traducir(e)
}

export async function cambiarActivoSeccion(ambito: Ambito, id: string, activo: boolean): Promise<string | null> {
  const e = await clienteConAmbito(ambito).escribir('rrhh_eval_secciones', id, { activo }, 'Esa sección')
  return e === null ? null : traducir(e)
}

export async function cambiarActivoPreguntaEn(ambito: Ambito, id: string, activo: boolean): Promise<string | null> {
  const e = await clienteConAmbito(ambito).escribir('rrhh_eval_preguntas', id, { activo }, 'Esa pregunta')
  return e === null ? null : traducir(e)
}

export interface DatosPregunta {
  seccionId: string
  orden: number
  aplicaAuto: boolean
  aplicaLider: boolean
  aplicaEquipo: boolean
}

export interface DatosVersion {
  texto: string
  textoOtro: string
  tipo: TipoRespuesta
  niveles: string[]
  obligatoria: boolean
  permiteSinInfo: boolean
}

const filaVersion = (d: DatosVersion) => ({
  texto: d.texto,
  texto_otro: d.textoOtro,
  tipo: d.tipo,
  niveles: d.niveles,
  obligatoria: d.obligatoria,
  permite_sin_info: d.permiteSinInfo,
})

const filaPregunta = (d: DatosPregunta) => ({
  seccion_id: d.seccionId,
  orden: d.orden,
  aplica_auto: d.aplicaAuto,
  aplica_lider: d.aplicaLider,
  aplica_equipo: d.aplicaEquipo,
})

/** Una versión nueva (la 1 de una pregunta recién creada, o la N+1 de una ya usada por un ciclo). */
export async function crearVersionEn(
  ambito: Ambito, empresaId: string, preguntaId: string, version: number, datos: DatosVersion,
): Promise<string | null> {
  const r = await clienteConAmbito(ambito).insertarEnEmpresa('rrhh_eval_pregunta_versiones', empresaId, {
    pregunta_id: preguntaId, version, ...filaVersion(datos),
  })
  return r.error === null ? null : traducir(r.error)
}

/** Una pregunta nueva con su versión 1. Si la versión falla, la pregunta se borra: sin versión no se ve. */
export async function crearPreguntaEn(
  ambito: Ambito, datos: DatosPregunta, version: DatosVersion,
): Promise<Alta> {
  const db = clienteConAmbito(ambito)
  const alta = await db.insertar('rrhh_eval_preguntas', filaPregunta(datos))
  if (alta.error) return { ok: false, error: traducir(alta.error) }
  const id = (alta.data[0] as { id?: string } | undefined)?.id
  if (!id) return { ok: false, error: ERROR_GENERICO_BANCO }
  const error = await crearVersionEn(ambito, alta.empresa, id, 1, version)
  if (error) {
    const deshacer = await db.borrar('rrhh_eval_preguntas', id, 'Esa pregunta')
    if (deshacer) console.error('Evaluaciones: no se pudo deshacer la pregunta sin versión:', deshacer)
    return { ok: false, error }
  }
  return { ok: true, id }
}

/** Sección, orden y a quién aplica: viven en la pregunta y nunca crean versión. */
export async function actualizarPreguntaEn(ambito: Ambito, id: string, datos: DatosPregunta): Promise<string | null> {
  const e = await clienteConAmbito(ambito).escribir('rrhh_eval_preguntas', id, filaPregunta(datos), 'Esa pregunta')
  return e === null ? null : traducir(e)
}

/**
 * Borra una versión vieja que ningún ciclo usa. Devuelve `copiada: true` si la base lo impidió por la
 * llave foránea (un ciclo la copió justo antes): en ese caso la versión se queda y no es un fallo.
 */
export async function borrarVersionEn(
  ambito: Ambito, id: string,
): Promise<{ error: string | null; copiada: boolean }> {
  const r = await clienteConAmbito(ambito).borrarConCodigo('rrhh_eval_pregunta_versiones', id, 'Esa versión')
  if (r.error === null) return { error: null, copiada: false }
  if (r.codigo === '23503') return { error: null, copiada: true }
  return { error: traducir(r.error), copiada: false }
}

/**
 * Cambia de lugar una fila con su vecina de la misma lista (`hermanas`, ya acotadas al ámbito y a la
 * misma sección). En el extremo no hace nada. Si dos filas comparten orden (datos viejos con el
 * default 0), intercambiar valores no movería nada: se renumera toda la lista por posición.
 */
export async function intercambiarOrden(
  ambito: Ambito,
  tabla: 'rrhh_eval_secciones' | 'rrhh_eval_preguntas',
  sujeto: string,
  hermanas: readonly { id: string; orden: number }[],
  id: string,
  direccion: 'arriba' | 'abajo',
): Promise<string | null> {
  const lista = [...hermanas].sort(porOrden)
  const i = lista.findIndex(f => f.id === id)
  const j = direccion === 'arriba' ? i - 1 : i + 1
  if (i < 0 || j < 0 || j >= lista.length) return null

  const db = clienteConAmbito(ambito)
  const escribir = async (fila: string, orden: number) => {
    const e = await db.escribir(tabla, fila, { orden }, sujeto)
    return e === null ? null : traducir(e)
  }

  const yo = lista[i]!
  const vecina = lista[j]!
  if (yo.orden !== vecina.orden) {
    return (await escribir(yo.id, vecina.orden)) ?? (await escribir(vecina.id, yo.orden))
  }
  const nueva = [...lista]
  nueva[i] = vecina
  nueva[j] = yo
  for (let k = 0; k < nueva.length; k++) {
    const fila = nueva[k]!
    if (fila.orden === k + 1) continue
    const error = await escribir(fila.id, k + 1)
    if (error) return error
  }
  return null
}
