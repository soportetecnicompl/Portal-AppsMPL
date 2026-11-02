import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import type { Alcance } from './alcance'
import { getSaldo, type SaldoDeColaborador } from './saldo-server'

/**
 * El saldo para PINTARLO en una pantalla: el de `getSaldo`, o `null` si no se pudo calcular.
 *
 * `getSaldo` lanza cuando una de sus lecturas falla, a propósito: un saldo calculado sin las
 * ausencias sale inflado y la persona pediría días que no tiene. Pero una pantalla no puede caerse
 * entera porque falló esa lectura: el tablero, el historial y la bandeja tienen mucho más que el
 * saldo. Acá el error se acota al bloque del saldo —que muestra «no se pudo calcular»— y se
 * registra sin datos de nadie.
 *
 * Es para pantallas. Las ACCIONES no lo usan: ahí no poder saber el saldo es no poder validar, y
 * siguen sin dejar pasar la solicitud (ver `solicitudes-actions.ts`).
 *
 * El `null` es el mismo de «fuera del ámbito o del alcance»: las vistas lo pintan igual, sin dar
 * ningún número.
 */
export async function getSaldoParaPantalla(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
  hoy: string,
): Promise<SaldoDeColaborador | null> {
  try {
    return await getSaldo(ambito, alcance, employeeId, hoy)
  } catch (e) {
    console.error('[saldo] no se pudo calcular el saldo para una pantalla:', e instanceof Error ? e.message : 'error desconocido')
    return null
  }
}
