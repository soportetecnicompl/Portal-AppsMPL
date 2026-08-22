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
