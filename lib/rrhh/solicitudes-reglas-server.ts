import 'server-only'
import { aniosIncompletos, contarDiasHabiles, expandirDias } from './habiles'
import { getFeriados } from './solicitudes'

/**
 * Las reglas de una solicitud que comparten las acciones de siempre (`solicitudes-actions.ts`) y
 * las de los permisos guiados. Viven acá y no en un archivo 'use server' porque allí todo export es
 * un endpoint público.
 */

/**
 * Calcula los días hábiles de un rango y avisa si falta cargar feriados.
 *
 * El aviso no es cosmético. Si un año no tiene feriados cargados, el conteo da MÁS días hábiles de
 * los reales y el número sale plausible: nadie lo notaría. Preferimos rechazar la operación antes
 * que registrar un cálculo que sabemos incompleto.
 */
export async function diasDelRango(
  desde: string,
  hasta: string,
): Promise<{ ok: true; dias: number; fechas: string[] } | { ok: false; error: string }> {
  const { fechas: feriados, aniosConMoviles } = await getFeriados()

  const faltantes = aniosIncompletos(desde, hasta, aniosConMoviles)
  if (faltantes.length > 0) {
    return {
      ok: false,
      error: `Faltan los feriados móviles de ${faltantes.join(' y ')} — Semana Santa y la Semana ` +
        `Morazánica. Sin ellos el conteo de días hábiles daría más días de los reales. Los fijos ` +
        `pueden estar sembrados y aun así faltar éstos. Cargalos antes de continuar.`,
    }
  }

  const dias = contarDiasHabiles(desde, hasta, feriados)
  if (dias === 0) {
    return { ok: false, error: 'El rango elegido no tiene ningún día hábil.' }
  }
  return { ok: true, dias, fechas: expandirDias(desde, hasta, feriados) }
}

/** El rechazo por saldo al crear: el mismo texto en la vía de siempre y en la guiada. */
export function mensajeSaldoInsuficiente(dias: number, disponible: number): string {
  return `La solicitud son ${dias} días hábiles y el saldo disponible es ${disponible}.`
}
