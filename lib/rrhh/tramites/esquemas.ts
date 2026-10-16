import { z } from 'zod'
import { MAX_BYTES, TIPOS_PERMITIDOS, saneadoDeNombre } from '../documentos'
import {
  MAX_ASUNTO, MAX_CUERPO_PLANTILLA, MAX_DESCRIPCION, MAX_DESTINATARIO, MAX_NOMBRE_PLANTILLA, MAX_RESOLUCION,
  MODELOS_CONSTANCIA, TIPO_TRAMITE_META, type TipoTramite,
} from './tipos'

/**
 * Lo que se valida al crear un trámite, al adjuntar un archivo y al resolverlo. Módulo PURO.
 *
 * Ningún esquema tiene `.default()` ni se usa con `.partial()` (en zod 4 conservaría los defaults).
 * Los campos que no están en el esquema se descartan (zod 4 los quita): la persona, la empresa, el
 * estado, el número, el documento y los correos de un trámite NUNCA vienen del cliente. Tampoco
 * `hasta` ni `dias` de un permiso: el servidor calcula el rango.
 *
 * `MAX_DESTINATARIO` no tiene CHECK en SQL (el destinatario vive dentro de `datos`): este esquema es
 * la única barrera de ese tope. El asunto (150), la descripción de una solicitud libre (4000) y la
 * resolución (1000) espejan los CHECK de la migración (se recorta antes de medir y se guarda recortado:
 * el asunto, cuyo CHECK mide con `btrim`, nunca se niega por los espacios de alrededor).
 * El detalle de una constancia o de un permiso es MÁS CORTO que su CHECK: 1000 acá contra los 4000 de
 * `descripcion` en SQL, que es la misma columna que la de la solicitud libre.
 */

const detalle = z.string().trim().max(1000, 'El detalle no puede pasar de 1000 caracteres')

/** Una fecha ISO `AAAA-MM-DD` que existe en el calendario (rechaza 2026-02-30). */
function esFechaReal(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const f = new Date(Date.UTC(y, mo - 1, d))
  return f.getUTCFullYear() === y && f.getUTCMonth() === mo - 1 && f.getUTCDate() === d
}

export const constanciaSchema = z.object({
  tipo: z.enum(['constancia_sin_sueldo', 'constancia_con_sueldo']),
  destinatario: z.string().trim().max(MAX_DESTINATARIO, `El destinatario no puede pasar de ${MAX_DESTINATARIO} caracteres`).optional(),
  descripcion: detalle.optional(),
})

export const libreSchema = z.object({
  tipo: z.literal('libre'),
  asunto: z.string().trim().min(1, 'Escribe el asunto').max(MAX_ASUNTO, `El asunto no puede pasar de ${MAX_ASUNTO} caracteres`),
  descripcion: z.string().trim().min(1, 'Cuéntale a RRHH qué necesitas')
    .max(MAX_DESCRIPCION, `La descripción no puede pasar de ${MAX_DESCRIPCION} caracteres`),
})

/** Solo la clave y el inicio: el fin y los días los calcula el servidor con la política y los feriados. */
export const permisoSchema = z.object({
  tipo: z.literal('permiso_especial'),
  permiso: z.string().trim().min(1, 'Elige el permiso').max(60, 'El permiso no es válido')
    .regex(/^[a-z0-9_]+$/, 'El permiso no es válido'),
  desde: z.string().refine(esFechaReal, 'Elige una fecha de inicio válida'),
  descripcion: detalle.optional(),
})

export const nuevoTramiteSchema = z.discriminatedUnion('tipo', [constanciaSchema, libreSchema, permisoSchema])
export type NuevoTramite = z.infer<typeof nuevoTramiteSchema>
export type NuevoTramiteSimple = z.infer<typeof constanciaSchema> | z.infer<typeof libreSchema>

const tipoMime = z.string().refine(m => TIPOS_PERMITIDOS.includes(m), 'Solo se aceptan PDF e imágenes')
const bytes = z.number('El tamaño del archivo no es válido').int('El tamaño del archivo no es válido')
  .positive('El archivo está vacío')
  .max(MAX_BYTES, 'El archivo pesa más de 10 MB. Reduce el archivo e intenta de nuevo.')

/** Sin barras, sin `..` ni punto inicial: el nombre es solo una etiqueta, nunca decide la ruta. */
function nombreSeguro(n: string): string {
  const s = saneadoDeNombre(n).replace(/\.{2,}/g, '_').replace(/^\.+/, '')
  return s || 'archivo'
}

/** Lo que el cliente declara de UN archivo de una solicitud libre. La ruta la decide el servidor. */
export const archivoLibreSchema = z.object({
  nombre: z.string().trim().min(1, 'El archivo no tiene nombre').max(200, 'El nombre del archivo es demasiado largo')
    .transform(nombreSeguro),
  tipoMime,
  bytes,
})
export type ArchivoLibre = z.infer<typeof archivoLibreSchema>

/** El adjunto ya subido: lo arma el servidor, con la ruta que ÉL decidió (nunca la del cliente). */
export const adjuntoSchema = z.object({
  storagePath: z.string().min(1).max(400),
  nombreOriginal: z.string().trim().min(1).max(200),
  tipoMime,
  bytes,
})
export type Adjunto = z.infer<typeof adjuntoSchema>

export const resolucionSchema = z.string().trim()
  .max(MAX_RESOLUCION, `La respuesta no puede pasar de ${MAX_RESOLUCION} caracteres`)

export const motivoRechazoSchema = z.string().trim()
  .min(1, 'Escribe el motivo del rechazo: la persona lo va a leer')
  .max(MAX_RESOLUCION, `El motivo no puede pasar de ${MAX_RESOLUCION} caracteres`)

/** La fila de un trámite nuevo (constancia o solicitud libre) a partir de lo ya validado. */
export function filaDeNuevo(t: NuevoTramiteSimple): {
  tipo: TipoTramite; asunto: string; descripcion: string; datos: Record<string, unknown>
} {
  if (t.tipo === 'libre') return { tipo: 'libre', asunto: t.asunto, descripcion: t.descripcion, datos: {} }
  return {
    tipo: t.tipo,
    asunto: TIPO_TRAMITE_META[t.tipo].label,
    descripcion: t.descripcion ?? '',
    datos: { destinatario: t.destinatario ?? '' },
  }
}

/**
 * Los caracteres de ancho cero que el PDF quita al limpiar (`constancia-pdf.ts`, que es server-only y
 * no se puede importar acá): un texto hecho solo de ellos está vacío, aunque `trim` no lo vea así.
 */
const ANCHO_CERO = /[​-‍﻿⁠]/g

function tieneAlgoVisible(s: string): boolean {
  return s.normalize('NFC').replace(ANCHO_CERO, '').trim() !== ''
}

/**
 * Una versión nueva de una plantilla de constancia. Las plantillas no se editan: se versionan. Los
 * topes espejan los CHECK de la migración (que miden con `btrim`). Sin `activa` ni correo: una versión
 * nace inactiva y quién la creó sale de la sesión.
 */
export const plantillaSchema = z.object({
  modelo: z.enum(MODELOS_CONSTANCIA, { error: 'El modelo no es válido' }),
  nombre: z.string().trim().refine(tieneAlgoVisible, 'La versión necesita un nombre')
    .max(MAX_NOMBRE_PLANTILLA, `El nombre no puede pasar de ${MAX_NOMBRE_PLANTILLA} caracteres`),
  cuerpo: z.string().trim().refine(tieneAlgoVisible, 'Pega el texto de la constancia')
    .max(MAX_CUERPO_PLANTILLA, `El texto no puede pasar de ${MAX_CUERPO_PLANTILLA} caracteres`),
})
export type DatosPlantilla = z.infer<typeof plantillaSchema>
