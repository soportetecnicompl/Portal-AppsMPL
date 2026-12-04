import type { RespuestaHoja } from './hoja-equipos-server'

// Texto en pantalla de cada estado de la hoja de responsabilidad (spec §5.9). Módulo puro, sin
// 'use server' ni 'server-only': lo comparten la acción y las vistas del IT Manager. El import de
// arriba es solo de tipo, así que no arrastra código de servidor al cliente.

/** El aviso para el usuario. Cadena vacía = no hay nada que decir (`no_aplica`). */
export function avisoHoja(r: RespuestaHoja, correo?: string): string {
  switch (r.estado) {
    case 'solicitado':
      return correo?.trim()
        ? `Se envió la hoja de responsabilidad a ${correo.trim()}`
        : 'Se envió la hoja de responsabilidad al correo corporativo'
    case 'sin_correo':
      return 'La persona no tiene correo corporativo: no se pudo enviar la hoja'
    case 'no_enviado':
      return 'La hoja se creó pero el correo no salió; reenvíala desde el botón'
    case 'ya_existia':
      return 'Ya tiene una hoja pendiente o firmada'
    case 'no_aplica':
      return ''
    case 'error':
      return r.mensaje?.trim() || 'No se pudo pedir la hoja de responsabilidad'
  }
}

/** Si el aviso se pinta como éxito (verde) o como problema. `no_aplica` no pinta nada. */
export function hojaSinProblema(r: RespuestaHoja): boolean {
  return r.estado === 'solicitado' || r.estado === 'ya_existia' || r.estado === 'no_aplica'
}
