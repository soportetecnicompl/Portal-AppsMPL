/**
 * El saludo del inicio de RRHH según la hora en Honduras, y la fecha larga que lo acompaña.
 *
 * La hora se toma de `America/Tegucigalpa` y no de la del servidor: el servidor corre en UTC, y a
 * las 7 pm hondureñas ya es "mañana" para él. Puro y con el instante como parámetro para poder
 * probarlo sin reloj.
 */
const ZONA = 'America/Tegucigalpa'

export function saludoSegunHora(instante: Date = new Date()): string {
  const hora = Number(
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: ZONA }).format(instante),
  ) % 24
  if (hora < 12) return 'Buenos días'
  if (hora < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

/** "jueves 11 de diciembre", en español y en hora de Honduras. */
export function fechaLarga(instante: Date = new Date()): string {
  return new Intl.DateTimeFormat('es-HN', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: ZONA,
  }).format(instante).replace(',', '')
}
