/**
 * Traduce lo que devuelve Google a algo que le sirva a quien está mirando la pantalla.
 *
 * Módulo PURO. La regla que lo gobierna está en la última rama: un error desconocido NUNCA se
 * traga. El texto crudo de Google es peor que un mensaje lindo, pero infinitamente mejor que
 * "ocurrió un error" — al menos se puede buscar.
 */

export interface FalloGoogle {
  status: number
  /** `error.errors[0].reason` del cuerpo de Google. '' si no vino. */
  razon: string
  mensaje: string
}

/** Extrae el fallo del cuerpo de una respuesta de error, sin confiar en su forma. */
export function leerFallo(status: number, cuerpo: unknown): FalloGoogle {
  const e = (cuerpo as { error?: { message?: string; errors?: { reason?: string }[] } })?.error
  return {
    status,
    razon: e?.errors?.[0]?.reason ?? '',
    mensaje: e?.message ?? '',
  }
}

export function traducirError(fallo: FalloGoogle, dominio: string): string {
  const { status, razon, mensaje } = fallo

  if (status === 409 || razon === 'duplicate') {
    return `Ya existe una cuenta con ese correo en ${dominio}`
  }
  if (status === 401 || status === 403) {
    return `La cuenta de servicio no está autorizada en ${dominio}. Revisá la delegación de todo el dominio en la consola de ese tenant.`
  }
  if (status === 404) {
    return `Esa cuenta no existe en ${dominio}`
  }
  if (status === 412 || /2sv|two.step/i.test(mensaje)) {
    return 'Esa persona todavía no activó la verificación en dos pasos, así que Google no puede generarle códigos de respaldo.'
  }
  if (status === 400 && /password/i.test(mensaje)) {
    return 'La contraseña no cumple la política del dominio'
  }

  return `Google respondió ${status}: ${mensaje || 'sin detalle'}`
}
