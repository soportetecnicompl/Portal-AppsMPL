/**
 * Lo que se decide sobre los datos de Google. Módulo PURO: recibe arreglos, devuelve listas.
 */

/**
 * `lastLoginTime` de una cuenta que nunca inició sesión vuelve como el epoch. Se traduce a `null`
 * o la pantalla informa que el último acceso fue en 1970.
 */
export function ultimoAccesoReal(lastLoginTime: string): string | null {
  if (!lastLoginTime) return null
  return Date.parse(lastLoginTime) <= 0 ? null : lastLoginTime
}
