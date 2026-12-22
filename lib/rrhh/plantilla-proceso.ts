// Las reglas del editor de pasos de los procesos, sin base de datos ni React.
//
// Viven aparte de `plantilla-proceso-actions.ts` por dos razones: ese archivo es 'use server' (solo
// puede exportar funciones async) y estas reglas se prueban sin simular nada.

import { TIPOS_DOCUMENTO } from './documentos'
import { esClaveDerivada, type Carril, type ClaseTarea } from './procesos'

export type TipoProceso = 'onboarding' | 'offboarding'

/** Los dos `type` de ticket que acepta el CHECK de `tickets` (y el de la plantilla). */
export const TIPOS_TICKET = [
  { valor: 'acceso', label: 'Acceso o cuenta' },
  { valor: 'equipo', label: 'Equipo' },
] as const

/** Los datos que una subida puede exigir junto con el documento (CHECK de la plantilla). */
export const DATOS_REQUERIDOS = [
  { valor: '', label: 'Ninguno' },
  { valor: 'num_ihss', label: 'Número de IHSS' },
  { valor: 'num_rap', label: 'Número de RAP' },
] as const

/** Cómo se comprueba cada clase, con las palabras de quien edita. */
export const CLASES: { valor: ClaseTarea; label: string }[] = [
  { valor: 'derivada', label: 'Se comprueba sola' },
  { valor: 'ticket', label: 'Ticket de IT' },
  { valor: 'declarativa', label: 'Se marca a mano' },
  { valor: 'subida', label: 'Subir un documento' },
  { valor: 'firma', label: 'Firma del colaborador' },
]

export const CARRILES: { valor: Carril; label: string }[] = [
  { valor: 'rrhh', label: 'RRHH' },
  { valor: 'it', label: 'IT' },
]

export interface EntradaTarea {
  id?: string
  tipo_proceso: TipoProceso
  clave: string
  titulo: string
  carril: Carril
  clase: ClaseTarea
  orden: number
  obligatoria: boolean
  ticket_type: string
  tipo_documento: string
  dato_requerido: string
  activo: boolean
  /** Solo para clase 'firma': la plantilla de firma que se pide. La resuelve y valida la acción. */
  plantilla_firma_id?: string | null
}

/** Lo que se sabe del paso que se edita (la fila guardada). */
export interface TareaGuardada {
  tipo_proceso: TipoProceso
  clave: string
  clase: ClaseTarea
  carril: Carril
}

export type ValidacionTarea =
  | { ok: true; valores: Omit<EntradaTarea, 'id'> }
  | { ok: false; error: string }

const ERR = (error: string): { ok: false; error: string } => ({ ok: false, error })

const CLAVE_VALIDA = /^[a-z0-9_]{1,60}$/
const TIPOS_PROCESO: TipoProceso[] = ['onboarding', 'offboarding']

/**
 * Valida y normaliza un paso. NO mira la base: la unicidad de la clave y la plantilla de firma las
 * resuelve la acción. Lo que no aplica a la clase se limpia (un paso declarativo no lleva tipo de
 * ticket ni de documento) en vez de rechazarse: el formulario oculta esos campos.
 *
 * Con `existente` (edición): la clave, el tipo de proceso y —si es derivada— la clase y el carril no
 * cambian. Son las cosas que el motor y los procesos ya abiertos usan para reconocer el paso.
 */
export function validarTareaPlantilla(entrada: EntradaTarea, existente?: TareaGuardada | null): ValidacionTarea {
  const titulo = (entrada.titulo ?? '').trim()
  if (!titulo) return ERR('Escribe el título del paso')
  if (titulo.length > 120) return ERR('El título es demasiado largo (máximo 120 caracteres)')
  if (!TIPOS_PROCESO.includes(entrada.tipo_proceso)) return ERR('El tipo de proceso no es válido')
  if (!CARRILES.some(c => c.valor === entrada.carril)) return ERR('Elige quién hace el paso')
  if (!CLASES.some(c => c.valor === entrada.clase)) return ERR('Elige cómo se comprueba el paso')
  if (!Number.isInteger(entrada.orden) || entrada.orden < 0 || entrada.orden > 9999) {
    return ERR('El orden debe ser un número entero entre 0 y 9999')
  }
  if (!CLAVE_VALIDA.test(entrada.clave ?? '')) return ERR('La clave del paso no es válida')

  if (existente) {
    if (existente.tipo_proceso !== entrada.tipo_proceso) return ERR('Un paso no puede cambiar de proceso')
    if (existente.clave !== entrada.clave) return ERR('La clave de un paso existente no se puede cambiar')
    if (existente.clase === 'derivada' && (entrada.clase !== 'derivada' || existente.carril !== entrada.carril)) {
      return ERR('Un paso que se comprueba solo no cambia de tipo ni de responsable')
    }
    if (existente.clase !== 'derivada' && entrada.clase === 'derivada') {
      return ERR('Un paso que ya existe no puede pasar a comprobarse solo')
    }
  }

  if (entrada.clase === 'derivada' && !esClaveDerivada(entrada.clave)) {
    return ERR('Ese paso no se puede comprobar solo: el sistema no sabe cómo averiguarlo')
  }

  let ticket_type = ''
  if (entrada.clase === 'ticket') {
    if (!TIPOS_TICKET.some(t => t.valor === entrada.ticket_type)) return ERR('Elige el tipo de ticket')
    ticket_type = entrada.ticket_type
  }

  let tipo_documento = ''
  if (entrada.clase === 'subida' || entrada.clase === 'firma') {
    if (!entrada.tipo_documento) return ERR('Elige el tipo de documento')
    if (!TIPOS_DOCUMENTO.some(t => t.valor === entrada.tipo_documento)) return ERR('El tipo de documento no es válido')
    tipo_documento = entrada.tipo_documento
  }

  let dato_requerido = ''
  if (entrada.clase === 'subida') {
    if (!DATOS_REQUERIDOS.some(d => d.valor === (entrada.dato_requerido ?? ''))) return ERR('El dato que se pide no es válido')
    dato_requerido = entrada.dato_requerido ?? ''
  }

  return {
    ok: true,
    valores: {
      tipo_proceso: entrada.tipo_proceso,
      clave: entrada.clave,
      titulo,
      carril: entrada.carril,
      clase: entrada.clase,
      orden: entrada.orden,
      obligatoria: entrada.obligatoria === true,
      ticket_type,
      tipo_documento,
      dato_requerido,
      activo: entrada.activo === true,
    },
  }
}

/** «Entregar carné» -> «entregar_carne». Sin tildes, en minúscula, con guiones bajos. */
export function claveDeTitulo(titulo: string): string {
  const base = titulo
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50)
  return base || 'paso'
}

/** La clave del título, con un sufijo numérico si ya la usa otro paso del mismo tipo de proceso. */
export function claveUnica(titulo: string, existentes: Iterable<string>): string {
  const usadas = new Set(existentes)
  const base = claveDeTitulo(titulo)
  if (!usadas.has(base)) return base
  for (let n = 2; ; n++) {
    const candidata = `${base}_${n}`
    if (!usadas.has(candidata)) return candidata
  }
}
