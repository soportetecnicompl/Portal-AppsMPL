'use server'
import { revalidatePath } from 'next/cache'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import {
  validarTareaPlantilla, type EntradaTarea, type TareaGuardada, type TipoProceso,
} from './plantilla-proceso'
import { tareaTieneDocumento } from './checklist-firmas'
import type { Carril, ClaseTarea } from './procesos'

type Resultado = { ok: true } | { ok: false; error: string }

const SIN_PERMISO = 'No tienes permiso para cambiar los pasos de los procesos'
const TABLA = 'rrhh_plantilla_tareas'

/** Una fila de la plantilla tal como la muestra el editor. */
export interface TareaPlantilla {
  id: string
  tipo_proceso: TipoProceso
  carril: Carril
  clase: ClaseTarea
  clave: string
  titulo: string
  orden: number
  obligatoria: boolean
  ticket_type: string
  tipo_documento: string
  dato_requerido: string
  plantilla_firma_id: string | null
  /** El documento se pide por nombre (PDF) o por código (texto); el id puede venir vacío. */
  plantilla_firma_nombre?: string | null
  plantilla_firma_tipo?: string | null
  plantilla_firma_codigo?: string | null
  activo: boolean
}

const COLUMNAS =
  'id,tipo_proceso,carril,clase,clave,titulo,orden,obligatoria,ticket_type,tipo_documento,dato_requerido,plantilla_firma_id,plantilla_firma_nombre,plantilla_firma_tipo,plantilla_firma_codigo,activo'

/**
 * Los pasos de un tipo de proceso, activos e inactivos, por `orden`.
 *
 * Es de solo lectura y SÍ comprueba el permiso: la pantalla es de quien edita, y las inactivas no
 * las lee nadie más. La plantilla es GLOBAL (la tabla no tiene `empresa_id`; ver
 * 20261130000000_rrhh_desempeno_procesos_empresa.sql), así que se lee sin ámbito, igual que
 * `getPlantilla` al iniciar un proceso.
 */
export async function getPlantillaCompleta(tipo: TipoProceso): Promise<TareaPlantilla[]> {
  const { perms } = await requireRrhhPerms()
  if (!perms.canEdit) throw new Error(SIN_PERMISO)
  const { data, error } = await getSupabase()
    .from(TABLA)
    .select(COLUMNAS)
    .eq('tipo_proceso', tipo)
    .order('orden')
  if (error) throw new Error(`No se pudieron leer los pasos: ${error.message}`)
  return (data ?? []) as unknown as TareaPlantilla[]
}

/**
 * Crea o edita un paso de la plantilla.
 *
 * ── Solo procesos nuevos ──
 * Escribe SOLO en `rrhh_plantilla_tareas`. La checklist se copia al crear el proceso
 * (`asegurarChecklist`), así que los procesos abiertos conservan los pasos con los que nacieron:
 * esta acción no lee ni escribe `rrhh_proceso_tareas`.
 *
 * ── La plantilla es global ──
 * No hay `empresa_id` en la tabla: un cambio vale para todas las empresas. Por eso basta `canEdit`
 * y no se exige una empresa elegida (editar los pasos desde el consolidado es legítimo).
 *
 * ── Los pasos de firma ──
 * El CHECK `rrhh_plantilla_firma_exige_plantilla` pide `plantilla_firma_id` en toda tarea de firma.
 * La persona que edita ELIGE el documento (`input.plantilla_firma_id`); la acción exige que exista y
 * esté activo para quien edita, y no elige nunca por su cuenta. Para otro tipo de paso se
 * guarda null. (Al pedir la firma el motor resuelve el documento por NOMBRE dentro de la empresa de
 * cada persona, así que este id solo fija CUÁL documento pide el paso.)
 */
export async function guardarTareaPlantilla(
  input: EntradaTarea,
): Promise<Resultado> {
  const { perms, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: SIN_PERMISO }

  const db = getSupabase()

  let existente = null as (TareaGuardada & {
    plantilla_firma_id: string | null
    plantilla_firma_nombre?: string | null
    plantilla_firma_tipo?: string | null
    plantilla_firma_codigo?: string | null
  }) | null
  if (input.id) {
    const { data, error } = await db
      .from(TABLA)
      .select('id,tipo_proceso,clave,clase,carril,plantilla_firma_id,plantilla_firma_nombre,plantilla_firma_tipo,plantilla_firma_codigo')
      .eq('id', input.id)
      .maybeSingle()
    if (error) return { ok: false, error: `No se pudo leer el paso: ${error.message}` }
    if (!data) return { ok: false, error: 'Ese paso ya no existe' }
    existente = data as unknown as NonNullable<typeof existente>
  }

  const v = validarTareaPlantilla(input, existente)
  if (!v.ok) return v

  if (!existente) {
    const { data, error } = await db
      .from(TABLA)
      .select('clave')
      .eq('tipo_proceso', v.valores.tipo_proceso)
    if (error) return { ok: false, error: `No se pudo comprobar la clave: ${error.message}` }
    if (((data ?? []) as unknown as { clave: string }[]).some(f => f.clave === v.valores.clave)) {
      return { ok: false, error: 'Ya hay un paso con ese nombre en este proceso. Cambia el título.' }
    }
  }

  // Un paso que no es de firma no guarda documento. Uno de firma que ya tiene documento lo CONSERVA
  // mientras no se elija otro: puede ser un texto o un nombre que este formulario no sabe ofrecer.
  const conserva = v.valores.clase === 'firma' && existente?.clase === 'firma' && tareaTieneDocumento(existente)
    && (!input.plantilla_firma_id || input.plantilla_firma_id === existente.plantilla_firma_id)
  let documento: Record<string, string | null> = conserva ? {} : {
    plantilla_firma_id: null, plantilla_firma_nombre: null, plantilla_firma_tipo: 'pdf', plantilla_firma_codigo: null,
  }
  if (v.valores.clase === 'firma' && !conserva) {
    if (!input.plantilla_firma_id) return { ok: false, error: 'Elige el documento que se va a firmar' }
    const { data, error } = await clienteConAmbito(ambito)
      .tabla('rrhh_plantillas_firma', 'id,nombre')
      .eq('id', input.plantilla_firma_id)
      .eq('activa', true)
      .maybeSingle()
    if (error) return { ok: false, error: `No se pudo leer las plantillas de firma: ${error.message}` }
    if (!data) return { ok: false, error: 'Ese documento no existe o ya no está activo. Elige otro.' }
    documento = {
      ...documento,
      plantilla_firma_id: input.plantilla_firma_id,
      plantilla_firma_nombre: (data as unknown as { nombre: string }).nombre,
    }
  }

  const { tipo_proceso: _tipo, ...campos } = v.valores
  const fila = { ...campos, ...documento }

  const { error } = existente
    ? await db.from(TABLA).update(fila).eq('id', input.id!)
    : await db.from(TABLA).insert({ tipo_proceso: v.valores.tipo_proceso, ...fila })
  if (error) {
    if ('code' in error && error.code === '23505') {
      return { ok: false, error: 'Ya hay un paso con ese nombre en este proceso. Cambia el título.' }
    }
    return { ok: false, error: `No se pudo guardar el paso: ${error.message}` }
  }

  revalidatePath('/portales/rrhh/plantillas-proceso')
  return { ok: true }
}

/** Las plantillas de firma ACTIVAS que puede elegir un paso de firma: solo id y nombre. */
export async function getPlantillasFirmaActivas(): Promise<{ id: string; nombre: string }[]> {
  const { perms, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) throw new Error(SIN_PERMISO)
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_plantillas_firma', 'id,nombre')
    .eq('activa', true)
    .order('nombre')
  if (error) throw new Error(`No se pudieron leer las plantillas de firma: ${error.message}`)
  return (data ?? []) as unknown as { id: string; nombre: string }[]
}
