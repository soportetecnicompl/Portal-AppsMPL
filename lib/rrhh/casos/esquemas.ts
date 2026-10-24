// Esquemas de entrada de los casos de RRHH (zod 4). Sin I/O y sin leer el reloj.
//
// Dos reglas atan a todo el archivo:
//  - Ningún esquema acepta un campo que identifique a quien reporta (reportado_por, employee_id,
//    correo, email…): el servidor lo toma de la sesión, jamás de la entrada. Por eso todos los
//    objetos son estrictos: un campo de más se rechaza en vez de ignorarse.
//  - Los mensajes de error son fijos y nunca repiten lo que escribió la persona.
// Sin .default() ni .partial(): un esquema de edición con defaults pisaría la fila entera.
import { z } from 'zod'
import { MAX_BYTES, TIPOS_PERMITIDOS } from '@/lib/rrhh/documentos'
import { MAX_ADJUNTOS, TIPOS_CASO } from './tipos'

const MAX_TEXTO = 5000
const MAX_INVOLUCRADOS = 10
const MAX_NOMBRE_LIBRE = 120
const MAX_NOMBRE_ARCHIVO = 255

// Igual que el CHECK rrhh_caso_documentos_path de la migración: casos/<uuid v4>, sin nombre ni extensión.
const PATH_ADJUNTO = /^casos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const FECHA = /^\d{4}-\d{2}-\d{2}$/

/** ¿Existe ese día en el calendario? (UTC: nunca la zona del proceso). */
function esDiaReal(dia: string): boolean {
  const [y, m, d] = dia.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === dia
}

/** Objeto estricto cuyo error por campo de más no nombra el campo (lo escribió quien llama). */
function estricto<T extends z.ZodRawShape>(forma: T) {
  return z.strictObject(forma, {
    error: (i) => {
      if (i.code === 'unrecognized_keys') return 'La solicitud trae datos que no se aceptan'
      if (i.code === 'invalid_type') return MENSAJE_GENERICO
      return undefined
    },
  })
}

const MENSAJE_GENERICO = 'Los datos enviados no son válidos'

// Mensajes por defecto de zod (en inglés): si llega uno, es que a esa regla le faltó el suyo.
const MENSAJE_DE_ZOD = /^(Invalid|Too (small|big)|Unrecognized|Input|Expected)/

/**
 * El único camino para mostrar o registrar un error de estos esquemas: devuelve el mensaje del
 * primer issue y nada más. El issue crudo trae los nombres de claves que escribió la persona
 * (`keys`, también dentro de `invalid_union`); en un reporte anónimo eso no debe viajar de vuelta
 * ni a un log. Nunca serializa issues.
 */
export function primerError(r: { success: false; error: z.ZodError }): string {
  const m = r.error.issues[0]?.message
  return typeof m === 'string' && m && !MENSAJE_DE_ZOD.test(m) ? m : MENSAJE_GENERICO
}

const archivoCampos = {
  nombre: z
    .string({ error: 'El nombre del archivo no es válido' })
    .trim()
    .min(1, 'El nombre del archivo no es válido')
    .max(MAX_NOMBRE_ARCHIVO, 'El nombre del archivo es demasiado largo'),
  tipoMime: z
    .string({ error: 'El tipo de archivo no es válido' })
    .refine((t) => TIPOS_PERMITIDOS.includes(t), 'Solo se permiten PDF e imágenes'),
  bytes: z
    .number({ error: 'El tamaño del archivo no es válido' })
    .int('El tamaño del archivo no es válido')
    .min(1, 'El archivo está vacío')
    .max(MAX_BYTES, 'El archivo pesa más de 10 MB'),
}

/** Lo que se envía para pedir la URL de subida de un archivo. */
export const archivoSchema = estricto(archivoCampos)
export type Archivo = z.infer<typeof archivoSchema>

/** Un archivo ya subido: su objeto de Storage es casos/<uuid>. */
export const adjuntoSchema = estricto({
  path: z.string({ error: 'El adjunto no es válido' }).regex(PATH_ADJUNTO, 'El adjunto no es válido'),
  ...archivoCampos,
})
export type Adjunto = z.infer<typeof adjuntoSchema>

/** Los paths que subió un envío que no llegó a reportar: solo `casos/<uuid v4>`, hasta MAX_ADJUNTOS. */
export const subidasSchema = z
  .array(z.string({ error: 'Los adjuntos no son válidos' }).regex(PATH_ADJUNTO, 'Los adjuntos no son válidos'), {
    error: 'Los adjuntos no son válidos',
  })
  .max(MAX_ADJUNTOS, 'Los adjuntos no son válidos')

const involucradoSchema = z.union(
  [
    estricto({
      employeeId: z.uuid({ error: 'La persona elegida no es válida' }),
    }),
    estricto({
      nombreLibre: z
        .string({ error: 'Escribe el nombre de la persona' })
        .trim()
        .min(1, 'Escribe el nombre de la persona')
        .max(MAX_NOMBRE_LIBRE, 'El nombre de la persona es demasiado largo (máximo 120 caracteres)'),
    }),
  ],
  { error: 'Indica a la persona involucrada por su ficha o por su nombre' },
)

/**
 * Esquema del reporte. `hoy` (YYYY-MM-DD, de `fechaEnHonduras()`) lo pasa quien llama: el módulo
 * no lee el reloj, y así la regla "no posterior a hoy" se prueba sin fingir la hora.
 */
export function reporteSchemaPara(hoy: string) {
  return estricto({
    tipo: z.enum(TIPOS_CASO, { error: 'Elige el tipo de caso' }),
    descripcion: z
      .string({ error: 'Cuenta qué pasó' })
      .trim()
      .min(20, 'Cuenta un poco más qué pasó (al menos 20 caracteres)')
      .max(MAX_TEXTO, 'La descripción es demasiado larga (máximo 5000 caracteres)'),
    fechaHechos: z
      .string({ error: 'La fecha de los hechos no es válida' })
      .refine((f) => FECHA.test(f) && esDiaReal(f), 'La fecha de los hechos no es válida')
      .refine((f) => f <= hoy, 'La fecha de los hechos no puede ser futura')
      .nullable(),
    involucrados: z.array(involucradoSchema, { error: 'Los involucrados no son válidos' }).max(
      MAX_INVOLUCRADOS,
      'Puedes indicar hasta 10 personas involucradas',
    ),
    anonimo: z.boolean({ error: 'Indica si quieres reportar de forma anónima o con tu nombre' }),
    adjuntos: z
      .array(adjuntoSchema, { error: 'Los adjuntos no son válidos' })
      .max(MAX_ADJUNTOS, `Puedes adjuntar hasta ${MAX_ADJUNTOS} archivos`)
      .refine((a) => new Set(a.map((x) => x.path)).size === a.length, 'Los adjuntos no pueden repetirse'),
  })
}
export type EntradaReporte = z.infer<ReturnType<typeof reporteSchemaPara>>

const textoLargo = (vacio: string) =>
  z
    .string({ error: vacio })
    .trim()
    .min(1, vacio)
    .max(MAX_TEXTO, 'El texto es demasiado largo (máximo 5000 caracteres)')

export const mensajeSchema = estricto({
  texto: textoLargo('Escribe un mensaje'),
})
export type EntradaMensaje = z.infer<typeof mensajeSchema>

export const resolucionSchema = estricto({
  resolucion: textoLargo('Escribe cómo se resolvió el caso'),
  mensaje: textoLargo('El mensaje no puede estar vacío').nullable(),
})
export type EntradaResolucion = z.infer<typeof resolucionSchema>
