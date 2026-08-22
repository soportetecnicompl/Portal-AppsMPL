import { identidadDelTermino } from './termino-busqueda'

/**
 * Identidad del asegurado que se guarda en el reclamo y viaja al flujo de
 * Salesforce.
 *
 * El flujo `consultar-polizas` mapea `identidad` desde Identidad_texto__c
 * (con respaldo en el Identidad__c del Account del titular), pero puede venir
 * vacía. Se cae entonces al término con el que se buscó — solo cuando ese
 * término ES una identidad: con la búsqueda ampliada puede ser un nombre o un
 * número de póliza, y guardar eso como identidad haría que el nodo "Validar
 * Identidad" del flujo de reclamos responda 403 para siempre.
 *
 * Un `??` no sirve aquí porque no cae con cadena vacía.
 */
export function identidadAsegurado(poliza: { identidad?: string }, terminoBuscado: string): string {
  const propia = poliza.identidad?.trim()
  if (propia) return propia
  return identidadDelTermino(terminoBuscado) ?? ''
}
