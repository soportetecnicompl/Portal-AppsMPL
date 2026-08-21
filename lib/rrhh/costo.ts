/**
 * Costo anual de un colaborador: salario, licencias y equipo amortizado.
 *
 * Es lo que Marcelo pidió explícitamente en el demo de Legadmi y lo que ningún sistema de MPL
 * puede hacer hoy, porque el dato está partido en dos: IT Manager tiene el costo de los equipos y
 * de las licencias, RRHH tiene el salario, y nadie los suma. Es la conexión §4.4 del spec hecha
 * un número.
 *
 * Módulo PURO: no toca Supabase ni el guard. Quién puede ver el salario lo decide quien llama.
 */

/**
 * Años en los que se amortiza un equipo para repartir su costo.
 *
 * **Es un supuesto, no un dato.** La vida útil contable de un equipo la define contabilidad, no
 * este archivo, y con QuickBooks de por medio puede que ya esté definida en otra parte. Cuatro
 * años es lo habitual para equipo de cómputo; la pantalla lo dice para que nadie lea la cifra
 * como si fuera oficial. Si contabilidad da otro número, se cambia aquí y nada más.
 */
export const ANIOS_AMORTIZACION = 4

/** Lo mínimo que se necesita de un equipo de IT Manager. */
export interface EquipoCosto {
  purchase_price?: number | null
}

/** Lo mínimo que se necesita de una licencia de IT Manager. */
export interface LicenciaCosto {
  cost_per_unit?: number | null
  billing_cycle?: string | null
}

export interface Costo {
  /** null cuando quien consulta no tiene permiso para ver compensación. */
  salarioAnual: number | null
  licenciasAnual: number
  equipoAnual: number
  total: number
  /**
   * True cuando el total NO incluye el salario. Existe para que la pantalla pueda decirlo: un
   * total parcial presentado como total completo es peor que no mostrar nada.
   */
  parcial: boolean
}

export function costoAnual(entrada: {
  /** Salario base MENSUAL. La base de sueldo en MPL es mensual, aunque la planilla sea quincenal. */
  salarioMensual: number | null
  equipos: readonly EquipoCosto[]
  licencias: readonly LicenciaCosto[]
}): Costo {
  const salarioAnual =
    entrada.salarioMensual === null || entrada.salarioMensual === undefined
      ? null
      : entrada.salarioMensual * 12

  const licenciasAnual = entrada.licencias.reduce((suma, l) => {
    const costo = l.cost_per_unit ?? 0
    // Un ciclo desconocido se cuenta como anual en vez de descartarse: descartarlo subestimaría
    // el costo en silencio, y para una cifra que va a Gerencia es mejor sobreestimar que mentir.
    return suma + (l.billing_cycle === 'monthly' ? costo * 12 : costo)
  }, 0)

  const equipoAnual =
    entrada.equipos.reduce((suma, e) => suma + (e.purchase_price ?? 0), 0) / ANIOS_AMORTIZACION

  return {
    salarioAnual,
    licenciasAnual,
    equipoAnual,
    total: (salarioAnual ?? 0) + licenciasAnual + equipoAnual,
    parcial: salarioAnual === null,
  }
}

/** Formato de lempiras para la interfaz. Separador de miles y dos decimales. */
export function lempiras(n: number): string {
  return `L ${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}
