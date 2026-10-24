/**
 * El día en que está Honduras. La fuente única para todo el portal.
 *
 * Vercel y Supabase corren en UTC, no en `America/Tegucigalpa`. Honduras es UTC-6 y no tiene
 * horario de verano, así que entre las 18:00 y la medianoche de Honduras el servidor ya está en
 * el día siguiente. Recortar a diez caracteres el ISO de un `new Date()` sin argumento devuelve
 * mañana durante esas seis horas: una solicitud de vacaciones queda fechada un día adelante, una
 * baja se graba con la fecha equivocada y una pantalla que dice "hoy" dice otra cosa.
 *
 * Esta función vivía en `lib/it-manager/fechas.ts` desde el PR #12, que arregló el mismo bug en
 * las renovaciones de licencias. Se mudó acá porque RRHH, Reclamos y las páginas la necesitan
 * igual, y hacer que RRHH importe de `it-manager` era un límite roto.
 *
 * `lib/fechas.test.ts` tiene el guardián que impide que el patrón vuelva a entrar al repo.
 */

import { ZONA } from '@/lib/formato'

/**
 * `Intl` con `timeZone` explícito es lo que ignora la zona del proceso — a diferencia de
 * `getFullYear()`/`getMonth()`/`getDate()`, que la leen. El locale `en-CA` da ISO `YYYY-MM-DD`.
 */
const FORMATO_ISO = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** El día ('YYYY-MM-DD') en que está Honduras en un instante dado. */
export function fechaEnHonduras(instante: Date = new Date()): string {
  return FORMATO_ISO.format(instante)
}
