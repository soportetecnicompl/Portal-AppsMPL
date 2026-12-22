import { z } from 'zod'

/** El código va en mayúsculas y sin espacios: es lo que compara el índice único de la base. */
export function normalizarCodigo(valor: string): string {
  return valor.trim().toUpperCase()
}

const nombre = z.string().trim().min(1, 'El nombre es obligatorio').max(120)
const codigo = z
  .string()
  .transform(normalizarCodigo)
  .refine(c => c.length <= 8, 'El código no puede pasar de 8 caracteres')

const correo = z
  .string()
  .trim()
  .max(120)
  .refine(c => c === '' || z.email().safeParse(c).success, 'El correo de la empresa no es válido')
const corto = z.string().trim().max(120)
const direccion = z.string().trim().max(300)

/**
 * Alta de empresa.
 *
 * `es_principal` NO está: es un invariante del grupo (una sola principal, hoy MPL Asesores) y no
 * un campo de formulario. `z.object()` descarta lo que no declara, así que mandarlo desde el
 * cliente no hace nada — que es exactamente lo que queremos.
 */
export const empresaCrearSchema = z.object({
  nombre,
  razon_social: z.string().trim().max(200).default(''),
  rtn: z.string().trim().max(40).default(''),
  codigo: codigo.default(''),
  activo: z.boolean().default(true),
  direccion: direccion.default(''),
  ciudad: corto.default(''),
  telefono: corto.default(''),
  correo: correo.default(''),
  representante_nombre: corto.default(''),
  representante_identidad: corto.default(''),
  representante_cargo: corto.default(''),
})

/**
 * Edición de empresa.
 *
 * Se declara APARTE y no como `empresaCrearSchema.partial()`. En zod 4 `.partial()` conserva los
 * `.default()`, así que el esquema derivado inyectaría `razon_social: ''`, `codigo: ''` y
 * `activo: true` en cada edición parcial — sobrescribiendo la fila entera con valores que nadie
 * escribió. Los defaults viven solo en el esquema de creación.
 */
export const empresaEditarSchema = z.object({
  nombre: nombre.optional(),
  razon_social: z.string().trim().max(200).optional(),
  rtn: z.string().trim().max(40).optional(),
  codigo: codigo.optional(),
  direccion: direccion.optional(),
  ciudad: corto.optional(),
  telefono: corto.optional(),
  correo: correo.optional(),
  representante_nombre: corto.optional(),
  representante_identidad: corto.optional(),
  representante_cargo: corto.optional(),
})
