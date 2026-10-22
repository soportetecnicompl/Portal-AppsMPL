// El ÚNICO `console` del módulo de casos.
//
// Recibe solo la etapa, de una lista cerrada: nunca el error, ni un id, ni un correo, ni texto del
// caso. Un `error.message` o `error.details` de Postgres puede traer la fila entera ("Failing row
// contains (...)": correo, hash, descripción), y un log con hora junto a un id liga un reporte
// anónimo con quien lo hizo. Por eso ni siquiera una etapa forzada con un cast se imprime tal cual.

const ETAPAS_CASO = [
  'reportar',
  'adjuntar',
  'seguimiento',
  'responder',
  'atender',
  'designar',
  'documento',
  'avisar',
  'receptores',
  // Un cambio de receptores sin registro que tampoco se pudo deshacer: hay que revisarlo a mano.
  'receptores-sin-registro',
  'corrida',
  // La bandeja de /casos no se pudo leer: la portada sigue para quien solo reporta.
  'bandeja',
] as const

export type EtapaCaso = (typeof ETAPAS_CASO)[number]

const ETAPAS: ReadonlySet<string> = new Set(ETAPAS_CASO)

export function registrarFallo(etapa: EtapaCaso): void {
  console.error(`[casos] falló: ${ETAPAS.has(etapa) ? etapa : 'desconocida'}`)
}
