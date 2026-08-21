export type ErrorBD = { code?: string; message?: string } | null | undefined

const POR_DEFECTO = 'No se pudo completar la operación. Intenta de nuevo.'

const MENSAJES: Record<string, string> = {
  '23505': 'Ese registro ya existe.',
  '23503': 'El registro al que apunta ya no existe.',
  '23514': 'Los datos no cumplen una regla de la base de datos.',
  '23502': 'Falta un dato obligatorio.',
  '22P02': 'Uno de los datos enviados tiene un formato inválido.',
}

interface Opciones {
  porDefecto?: string
  porCodigo?: Record<string, string>
}

/**
 * Traduce un error de Supabase/Postgres a un mensaje para el usuario.
 *
 * `P0001` es el código de un `raise exception` de nuestras propias funciones y
 * triggers: ese texto ya está escrito en español y pensado para el usuario, así
 * que se propaga tal cual. Cualquier otro código se mapea a un mensaje neutro:
 * el texto crudo de Postgres no debe llegar a la interfaz.
 */
export function mensajeDeError(error: ErrorBD, opciones: Opciones = {}): string {
  const porDefecto = opciones.porDefecto ?? POR_DEFECTO
  if (!error) return porDefecto

  if (error.code === 'P0001' && error.message) return error.message

  if (error.code) {
    const propio = opciones.porCodigo?.[error.code]
    if (propio) return propio
    const conocido = MENSAJES[error.code]
    if (conocido) return conocido
  }

  return porDefecto
}

/**
 * Forma estándar de devolver un fallo desde una Server Action: deja el error
 * crudo en el log del servidor (para poder diagnosticar) y devuelve al cliente
 * solo el mensaje en español.
 */
export function falla(error: ErrorBD, opciones: Opciones = {}): { error: string } {
  if (error) {
    console.error('[it-manager] error de base de datos', {
      code: error.code,
      message: error.message,
    })
  }
  return { error: mensajeDeError(error, opciones) }
}
