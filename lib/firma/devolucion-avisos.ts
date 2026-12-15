import type { RespuestaHoja } from './hoja-equipos-server'

// Texto en pantalla de cada estado de la constancia de devolución de equipos. Módulo puro, sin
// 'use server' ni 'server-only' (igual que hoja-equipos-avisos): lo comparten las vistas del IT
// Manager. El import de arriba es solo de tipo, así que no arrastra código de servidor al cliente.

/** El aviso para el usuario. Cadena vacía = no hay nada que decir (`no_aplica`). */
export function avisoDevolucion(r: RespuestaHoja, correo?: string): string {
  switch (r.estado) {
    case 'solicitado':
      return correo?.trim()
        ? `Se envió la constancia de devolución a ${correo.trim()}`
        : 'Se envió la constancia de devolución al correo personal de la persona'
    case 'sin_correo':
      return 'La persona no tiene correo personal: no se pudo enviar la constancia de devolución'
    case 'no_enviado':
      return 'La constancia se creó pero el correo no salió; reenvíala desde Firmas'
    case 'ya_existia':
      return 'Ya tiene una constancia de devolución pendiente'
    case 'no_aplica':
      return ''
    case 'error':
      return r.mensaje?.trim() || 'No se pudo pedir la constancia de devolución'
  }
}

/** Si el aviso se pinta como éxito (verde) o como problema. `no_aplica` no pinta nada. */
export function devolucionSinProblema(r: RespuestaHoja): boolean {
  return r.estado === 'solicitado' || r.estado === 'ya_existia' || r.estado === 'no_aplica'
}
