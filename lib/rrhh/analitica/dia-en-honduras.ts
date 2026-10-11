import { fechaEnHonduras } from '@/lib/it-manager/fechas'

/**
 * El día ('YYYY-MM-DD') de Honduras de una marca de tiempo de la base.
 *
 * Cortar el texto con `slice(0, 10)` da el día en UTC: una evaluación creada a las 20:00 en
 * Honduras ya es del día siguiente en UTC. La cifra y la lista de la analítica usan ESTA función,
 * para que cuenten el mismo día. Una fecha sin hora ya es un día y se deja igual.
 */
export function diaEnHonduras(marca: string): string {
  return marca.length <= 10 ? marca : fechaEnHonduras(new Date(marca))
}
