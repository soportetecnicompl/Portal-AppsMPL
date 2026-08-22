/**
 * Normaliza un nombre de catálogo para compararlo: minúsculas, sin diacríticos, sin espacios
 * de sobra y con los espacios internos colapsados.
 *
 * Existe porque `employees.dept` es texto libre escrito a mano y el backfill del Incremento 0
 * tiene que decidir cuándo dos valores son el mismo departamento. La MISMA regla está
 * replicada en SQL dentro de la migración de catálogos, para que el backfill y la aplicación
 * comparen igual; si esta cambia, hay que cambiar la otra.
 *
 * No fusiona nombres que solo comparten prefijo: en el padrón real 'Producción' y
 * 'Producción TGA' coexisten y son dos departamentos distintos.
 */
export function normalizarNombre(valor: string | null | undefined): string {
  if (!valor) return ''
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * Normaliza un CÓDIGO. Espejo de `rrhh_normalizar_codigo` en la migración.
 *
 * A diferencia de `normalizarNombre`, quita todo lo que no sea letra o dígito. Un código es un
 * identificador, así que la puntuación no lo distingue: 'ADM-01', 'adm 01', ' ADM-01 ' y 'ADM01' son
 * el mismo centro de costo escrito por cuatro personas distintas. Con el normalizador de nombres
 * —que conserva los guiones— entraban como cuatro centros, y eso se descubrió probando la migración.
 *
 * La que MANDA es la base: hay un índice único sobre `rrhh_normalizar_codigo(codigo)`. Esta función
 * existe para poder avisar con una frase antes de que la base rechace con un nombre de constraint.
 */
export function normalizarCodigo(valor: string | null | undefined): string {
  if (!valor) return ''
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}
