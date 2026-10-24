import { z } from 'zod'
import { esFechaReal } from '../tramites/permiso-especial'
import type { TipoGuiado } from './etapas'

/**
 * Lo que el colaborador puede mandar al pedir un permiso guiado. Módulo PURO.
 *
 * Cada caso es un objeto ESTRICTO: una clave que no está acá no se descarta en silencio, se
 * rechaza. Así una llamada directa a la acción con `employeeId`, `sueldoPropuesto`, `estado` o
 * `flujo` falla entera en vez de colarse a medias: la persona sale de la sesión, el sueldo lo fijan
 * el jefe y RRHH, y el estado y el flujo los decide el servidor. Por la misma razón los dos casos
 * por horas reciben `dia: 'hoy' | 'manana'` y nunca una fecha: la traduce el servidor con la hora de
 * Honduras.
 *
 * Sin `.default()` ni `.partial()` (zod 4). Los mensajes de los campos están escritos para personas;
 * todo lo demás —un tipo que no es guiado, una clave de más, un valor que no es texto— cae al mismo
 * error genérico, que no dice qué regla se tocó.
 */

export const DATOS_INVALIDOS = 'Los datos de la solicitud no son válidos.'

const MAX_TEXTO = 500
const MAX_DESTINO = 200
const MAX_DIAS_RANGO = 366

const fecha = (mensaje: string) => z.string().refine(esFechaReal, mensaje)

const hora = z.string().regex(
  /^([01]\d|2[0-3]):[0-5]\d$/,
  'Escribe las horas en formato de 24 horas, por ejemplo 08:30.',
)

const textoOpcional = z.string().trim().max(MAX_TEXTO, `El texto no puede pasar de ${MAX_TEXTO} caracteres.`).optional()

const dia = z.enum(['hoy', 'manana'])

/** Días del rango contando los dos extremos. Las fechas ya pasaron por `esFechaReal`. */
function diasInclusivos(desde: string, hasta: string): number {
  return (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000 + 1
}

function rangoCoherente(v: { desde: string; hasta: string }, ctx: z.RefinementCtx): void {
  if (!esFechaReal(v.desde) || !esFechaReal(v.hasta)) return
  if (v.hasta < v.desde) {
    ctx.addIssue({ code: 'custom', path: ['hasta'], message: 'La fecha de fin no puede ser anterior a la de inicio.' })
  } else if (diasInclusivos(v.desde, v.hasta) > MAX_DIAS_RANGO) {
    ctx.addIssue({ code: 'custom', path: ['hasta'], message: `El rango no puede pasar de ${MAX_DIAS_RANGO} días.` })
  }
}

const vacacionesSchema = z.strictObject({
  tipo: z.literal('vacaciones'),
  desde: fecha('Elige una fecha de inicio válida.'),
  hasta: fecha('Elige una fecha de fin válida.'),
  nota: textoOpcional,
}).superRefine(rangoCoherente)

const homeOfficeSchema = z.strictObject({
  tipo: z.literal('home_office'),
  desde: fecha('Elige una fecha de inicio válida.'),
  hasta: fecha('Elige una fecha de fin válida.'),
  motivo: textoOpcional,
}).superRefine(rangoCoherente)

const diligenciaSchema = z.strictObject({
  tipo: z.literal('diligencia_personal'),
  dia,
  horaDesde: hora,
  horaHasta: hora,
  motivo: z.string().trim()
    .min(1, 'Escribe el motivo de la diligencia.')
    .max(MAX_TEXTO, `El texto no puede pasar de ${MAX_TEXTO} caracteres.`),
})

/** `destino` es opcional en SQL; acá es obligatorio. */
const salidaSchema = z.strictObject({
  tipo: z.literal('salida_trabajo'),
  dia,
  horaDesde: hora,
  horaHasta: hora,
  destino: z.string().trim()
    .min(1, 'Escribe a dónde vas o por qué.')
    .max(MAX_DESTINO, `El destino no puede pasar de ${MAX_DESTINO} caracteres.`),
})

const solicitudGuiadaSchema = z.discriminatedUnion('tipo', [
  vacacionesSchema, homeOfficeSchema, diligenciaSchema, salidaSchema,
])

export type SolicitudGuiada = z.infer<typeof solicitudGuiadaSchema>

// Comprobación de tipos: los casos del esquema son exactamente los cuatro tipos guiados.
type _MismosTipos = [SolicitudGuiada['tipo']] extends [TipoGuiado]
  ? [TipoGuiado] extends [SolicitudGuiada['tipo']] ? true : never
  : never
const _mismosTipos: _MismosTipos = true
void _mismosTipos

/** Los mensajes por defecto de zod (en inglés) nunca llegan a la persona. */
const ZOD_POR_DEFECTO = /^(Invalid|Expected|Too (big|small)|Unrecognized|Required)/

export function leerSolicitudGuiada(
  entrada: unknown,
): { ok: true; datos: SolicitudGuiada } | { ok: false; error: string } {
  const p = solicitudGuiadaSchema.safeParse(entrada)
  if (p.success) return { ok: true, datos: p.data }

  // Una clave de más es un intento de mandar lo que no corresponde: nunca se explica cuál.
  if (p.error.issues.some(i => i.code === 'unrecognized_keys')) return { ok: false, error: DATOS_INVALIDOS }
  const mensaje = p.error.issues[0]?.message ?? ''
  return { ok: false, error: !mensaje || ZOD_POR_DEFECTO.test(mensaje) ? DATOS_INVALIDOS : mensaje }
}
