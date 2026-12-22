import 'server-only'
import { aniosIncompletos, contarDiasHabiles, expandirDias } from './habiles'
import { getFeriados } from './solicitudes'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'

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

/**
 * ¿Esas fechas ya tienen ausencias del mismo tipo? Se rechaza en vez de dejar que se crucen.
 *
 * El índice único de `rrhh_ausencias` es (persona, fecha, tipo, hora_desde) y las escrituras usan
 * `ignoreDuplicates`: una segunda solicitud para los mismos días no fallaba, pasaba la validación del
 * saldo y se aprobaba escribiendo CERO filas, y al cancelar la primera se borraban los días de las
 * dos. Se mira al crear y al aprobar (entre una y otra pudo aprobarse otra).
 *
 * `exceptoSolicitudId`: las ausencias de la propia solicitud no cuentan, para que reintentar una
 * aprobación a medias no choque consigo misma. Solo cuentan las de día completo (`hora_desde` nulo);
 * un permiso por horas no se cruza con unas vacaciones por este camino.
 *
 * Si la lectura falla se rechaza: aprobar sin poder comprobar el cruce es justo lo que se evita.
 */
export async function choqueDeAusencias(a: {
  ambito: Ambito
  employeeId: string
  tipo: string
  fechas: readonly string[]
  exceptoSolicitudId?: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (a.fechas.length === 0) return { ok: true }
  const { data, error } = await clienteConAmbito(a.ambito)
    .tabla('rrhh_ausencias', 'fecha,solicitud_id')
    .eq('employee_id', a.employeeId)
    .eq('tipo', a.tipo)
    .is('hora_desde', null)
    .in('fecha', [...a.fechas])
  if (error) {
    return { ok: false, error: 'No se pudo comprobar si esas fechas ya tienen días registrados. Intenta de nuevo.' }
  }
  const ocupadas = ((data ?? []) as unknown as { fecha: string; solicitud_id: string | null }[])
    .filter(f => !a.exceptoSolicitudId || f.solicitud_id !== a.exceptoSolicitudId)
    .map(f => f.fecha)
    .sort()
  if (ocupadas.length === 0) return { ok: true }
  const lista = ocupadas.slice(0, 3).join(', ') + (ocupadas.length > 3 ? ` y ${ocupadas.length - 3} más` : '')
  return {
    ok: false,
    error: `Esas fechas se cruzan con una solicitud ya aprobada de la misma persona (${lista}). ` +
      `Elige otras fechas o cancela la anterior.`,
  }
}

/** El rechazo por saldo al crear: el mismo texto en la vía de siempre y en la guiada. */
export function mensajeSaldoInsuficiente(dias: number, disponible: number): string {
  return `La solicitud son ${dias} días hábiles y el saldo disponible es ${disponible}.`
}
