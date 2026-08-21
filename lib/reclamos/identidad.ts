/**
 * Identidad del asegurado que se guarda en el reclamo y viaja al flujo de
 * Salesforce.
 *
 * El flujo `consultar-polizas` mapea `identidad` desde `Identidad_texto__c`,
 * que en Salesforce viene nulo, así que la póliza llega con la identidad
 * vacía. Hay que caer entonces a la identidad con la que se buscó: es la que
 * localizó la póliza, así que corresponde al mismo asegurado.
 *
 * Un `??` no sirve aquí porque no cae con cadena vacía, y una identidad vacía
 * hace que el nodo "Validar Identidad" del flujo de reclamos responda 403
 * ("La identidad ingresada no coincide con la póliza seleccionada").
 */
export function identidadAsegurado(poliza: { identidad?: string }, identidadBuscada: string): string {
  return poliza.identidad?.trim() || identidadBuscada.trim()
}
