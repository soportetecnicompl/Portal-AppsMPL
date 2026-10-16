import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { CaracterNoImprimibleError, caracteresNoImprimibles } from './constancia-pdf'
import type { DatosPlantilla } from './esquemas'
import type { Fallo } from './guard-tramites'
import { DATOS_DE_EJEMPLO, llavesSueltas, resolverConstancia } from './marcadores'
import { esConstancia, type ModeloConstancia } from './tipos'

/**
 * Las plantillas de constancia. Globales por diseño (la tabla no tiene `empresa_id`, como las
 * políticas): el membrete de cada empresa sale de `rrhh_empresas` al emitir. Por eso no hay filtro de
 * ámbito: la puerta es quién llama (`exigirResolutor` en las acciones, `puedeResolverTramites` en la
 * página), y el navegador nunca toca la tabla.
 *
 * Nunca se editan —lo impide un trigger: el texto es lo que una constancia emitida dice que usó—: se
 * inserta una versión nueva, inactiva, y se activa con `rrhh_tramite_plantilla_activar`, que apaga la
 * anterior del MISMO modelo en la misma transacción. Este módulo no hace ningún `update`.
 */

export interface PlantillaConstancia {
  id: string
  modelo: ModeloConstancia
  nombre: string
  cuerpo: string
  activa: boolean
  creada_por_email: string
  created_at: string
}

const COLUMNAS = 'id,modelo,nombre,cuerpo,activa,creada_por_email,created_at'

/** Todas las versiones, la más nueva primero: la pantalla muestra la historia. */
export async function getPlantillasConstancia(): Promise<PlantillaConstancia[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_tramite_plantillas')
    .select(COLUMNAS)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron leer las plantillas de constancia: ${error.message}`)
  return ((data ?? []) as unknown as PlantillaConstancia[]).filter(p => esConstancia(p.modelo))
}

/** La activa de un modelo, o null: sin plantilla activa no se emite (la acción lo dice). */
export async function getPlantillaActiva(modelo: ModeloConstancia): Promise<PlantillaConstancia | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_tramite_plantillas')
    .select(COLUMNAS)
    .eq('modelo', modelo)
    .eq('activa', true)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer la plantilla activa: ${error.message}`)
  const p = data as unknown as PlantillaConstancia | null
  return p && p.modelo === modelo && p.activa === true ? p : null
}

/**
 * Lo que una plantilla tiene que cumplir para guardarse, además del esquema: que se pueda emitir. Se
 * comprueba al GUARDAR para no activar una plantilla con la que después fallaría cada emisión.
 * Devuelve el primer motivo, en una frase para la persona, o null.
 *  1. Ningún marcador que su modelo no conozca (`{{sueldo}}` en la sin sueldo, typos, mal formados).
 *  2. Ninguna llave fuera de un marcador: saldría impresa.
 *  3. `{{nombre}}` presente: sin él la constancia no dice de quién es, y una carta pegada con un
 *     nombre real certificaría a esa persona para todos.
 *  4. Texto y nombre escribibles por el PDF (misma limpieza y misma fuente que la emisión).
 */
export async function validarPlantilla(datos: DatosPlantilla): Promise<string | null> {
  const r = resolverConstancia(datos.cuerpo, datos.modelo, DATOS_DE_EJEMPLO)
  if (r.desconocidos.length > 0) return `La plantilla usa marcadores que no existen en este modelo: ${r.desconocidos.join(', ')}`
  const suelta = llavesSueltas(datos.cuerpo)
  if (suelta !== null) {
    return `La plantilla tiene llaves sueltas que saldrían impresas en la constancia: «${suelta}». ` +
      'Los marcadores van con dos llaves de cada lado, como {{nombre}}.'
  }
  if (!r.usados.includes('nombre')) return 'La plantilla tiene que usar {{nombre}}: sin él, la constancia no dice de quién es.'
  const enCuerpo = await caracteresNoImprimibles(datos.cuerpo)
  if (enCuerpo.length > 0) return new CaracterNoImprimibleError(enCuerpo).message
  const enNombre = await caracteresNoImprimibles(datos.nombre)
  if (enNombre.length > 0) return new CaracterNoImprimibleError(enNombre).message.replace(/^El texto/, 'El nombre de la versión')
  return null
}

const NO_GUARDO: Fallo = { ok: false, error: 'No se pudo guardar la plantilla. Inténtalo de nuevo en un momento.' }
const NOMBRE_REPETIDO: Fallo = { ok: false, error: 'Ya hay una versión de esta constancia con ese nombre: ponle otro para distinguirlas.' }

const comparable = (s: string) => s.normalize('NFC').replace(/[​-‍﻿⁠]/g, '').trim().toLowerCase()

/**
 * Inserta una versión ya validada. Nace inactiva; quién la creó lo pasa la acción, desde la sesión.
 * Antes, mira que el modelo no tenga ya una versión con ese nombre (sin distinguir mayúsculas ni
 * espacios): la lista y la confirmación de activar nombran la versión, y dos iguales se confunden.
 * Es de MEJOR ESFUERZO: la tabla no tiene un único por nombre, así que dos guardados simultáneos con
 * el mismo nombre podrían pasar los dos.
 */
export async function crearPlantillaEn(datos: DatosPlantilla, email: string): Promise<{ ok: true; id: string } | Fallo> {
  const { data: existentes, error: errorLectura } = await getSupabase()
    .from('rrhh_tramite_plantillas')
    .select('id,modelo,nombre')
    .eq('modelo', datos.modelo)
  if (errorLectura) {
    console.error('Trámites: no se pudieron leer las plantillas antes de guardar una:', errorLectura.message)
    return NO_GUARDO
  }
  const nombre = comparable(datos.nombre)
  const repetido = ((existentes ?? []) as { modelo?: unknown; nombre?: unknown }[])
    .some(f => f.modelo === datos.modelo && typeof f.nombre === 'string' && comparable(f.nombre) === nombre)
  if (repetido) return NOMBRE_REPETIDO

  const { data, error } = await getSupabase()
    .from('rrhh_tramite_plantillas')
    .insert({ modelo: datos.modelo, nombre: datos.nombre, cuerpo: datos.cuerpo, activa: false, creada_por_email: email })
    .select('id')
    .maybeSingle()
  const id = (data as { id?: unknown } | null)?.id
  if (error || typeof id !== 'string') {
    // Solo el mensaje de la base: nunca el texto de la plantilla ni el correo.
    console.error('Trámites: no se pudo guardar una plantilla:', error?.message ?? 'sin datos')
    return NO_GUARDO
  }
  return { ok: true, id }
}

export const PLANTILLA_NO_EXISTE = 'La plantilla no existe'
const NO_ACTIVO = 'No se pudo activar la plantilla. Inténtalo de nuevo en un momento.'
const CHOQUE = 'Otra persona activó una versión al mismo tiempo: recarga la página y revisa cuál quedó activa.'

/**
 * Activa una versión. Primero la lee: si no existe se dice, y si ya es la activa no se toca (activar
 * dos veces la misma es idempotente, y se le avisa a quien apretó). Después, la función SQL: bloquea
 * todas las del modelo, así dos activaciones simultáneas se ordenan en vez de chocar; el modelo lo
 * toma de la fila, así que activar una versión nunca apaga la del otro modelo. Si aun así salta el
 * índice de "una sola activa", se pide recargar.
 */
export async function activarPlantillaEn(idRecibido: string): Promise<{ ok: true; yaEstabaActiva: boolean } | Fallo> {
  // Postgres devuelve el uuid en minúsculas: uno en mayúsculas es la misma plantilla.
  const id = idRecibido.toLowerCase()
  const { data, error: errorLectura } = await getSupabase()
    .from('rrhh_tramite_plantillas')
    .select('id,activa')
    .eq('id', id)
  if (errorLectura) {
    console.error('Trámites: no se pudo leer una plantilla para activarla:', errorLectura.message)
    return { ok: false, error: NO_ACTIVO }
  }
  // El doble cerrojo: el filtro pedido y el de memoria.
  const fila = ((data ?? []) as { id?: unknown; activa?: unknown }[]).find(f => f.id === id)
  if (!fila) return { ok: false, error: PLANTILLA_NO_EXISTE }
  if (fila.activa === true) return { ok: true, yaEstabaActiva: true }

  const { error } = await getSupabase().rpc('rrhh_tramite_plantilla_activar', { p_id: id })
  if (!error) return { ok: true, yaEstabaActiva: false }
  if (error.message === PLANTILLA_NO_EXISTE) return { ok: false, error: PLANTILLA_NO_EXISTE }
  if (error.message.includes('rrhh_tramite_plantillas_una_activa')) return { ok: false, error: CHOQUE }
  console.error('Trámites: no se pudo activar una plantilla:', error.message)
  return { ok: false, error: NO_ACTIVO }
}
