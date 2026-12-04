export type EstadoSolicitud = 'pendiente' | 'firmada' | 'vencida' | 'anulada'

// Vigencia del enlace de firma.
export const DIAS_VALIDEZ = 7

const MS_DIA = 24 * 60 * 60 * 1000

// Fecha de caducidad de una solicitud creada en `ahora`.
export function caducaEl(ahora: Date): Date {
  return new Date(ahora.getTime() + DIAS_VALIDEZ * MS_DIA)
}

// Estado real: una `pendiente` cuya caducidad ya llegó (ahora >= caduca_el) es `vencida`.
// Una fecha inválida falla cerrado (vencida). Los demás estados no dependen del tiempo.
export function estadoEfectivo(
  s: { estado: EstadoSolicitud; caduca_el: string },
  ahora: Date,
): EstadoSolicitud {
  if (s.estado !== 'pendiente') return s.estado
  const caduca = new Date(s.caduca_el).getTime()
  if (Number.isNaN(caduca) || ahora.getTime() >= caduca) return 'vencida'
  return 'pendiente'
}

export function puedeFirmar(estado: EstadoSolicitud): boolean {
  return estado === 'pendiente'
}

/** Forma mínima de un correo válido: la comparten el reenvío y la hoja de equipos. */
export const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
