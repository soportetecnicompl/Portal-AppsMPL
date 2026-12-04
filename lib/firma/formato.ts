import type { EstadoSolicitud } from './solicitud'

/** Cómo se llama cada estado de una solicitud en pantalla. */
export const ETIQUETA_ESTADO: Record<EstadoSolicitud, string> = {
  pendiente: 'Pendiente',
  firmada: 'Firmada',
  vencida: 'Vencida',
  anulada: 'Anulada',
}

const FORMATO = new Intl.DateTimeFormat('es-HN', {
  timeZone: 'America/Tegucigalpa', day: '2-digit', month: '2-digit', year: 'numeric',
})

/** Una fecha ISO como `04/12/2026` en hora de Honduras, o «—» si no es una fecha. */
export function fechaHn(iso: string | null | undefined): string {
  if (!iso) return '—'
  const t = Date.parse(iso)
  return Number.isNaN(t) ? '—' : FORMATO.format(new Date(t))
}

/**
 * Por qué no se puede reemitir la firma de una tarea, o null si se puede. Pura, como
 * `motivoSubidaBloqueada`: la pantalla no adivina. El permiso gana sobre el consolidado.
 */
export function motivoReemisionBloqueada(p: { puedeEditar: boolean; consolidado: boolean }): string | null {
  if (!p.puedeEditar) {
    return 'No tienes permiso para reemitir firmas. Pídele a RRHH que la reemita.'
  }
  if (p.consolidado) {
    return 'Estás viendo todas las empresas a la vez. Elige una sola empresa en el selector para reemitir la firma.'
  }
  return null
}
