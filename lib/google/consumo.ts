import type { SkuAsignado } from './licencias'

// Sin 'use server' a propósito: exportar algo de un módulo con esa directiva lo vuelve una Server
// Action pública, invocable por POST. Todo lo de acá es lógica pura y la usan la página, la ruta y
// la vista.

/** Un SKU de Google tal como se ofrece en un selector. */
export interface SkuConocido {
  skuId: string
  skuName: string
}

/**
 * Cuántas asignaciones tiene cada SKU en UN tenant: empresa → (SKU → cantidad).
 *
 * Es un objeto plano y no un `Map` porque viaja de la página (servidor) a la vista (cliente), y un
 * `Map` no se serializa. Va por empresa y no global porque el mismo SKU puede existir en dos
 * tenants: sumarlos le mostraría a una empresa el consumo de la otra.
 */
export type ConsumoPorEmpresa = Record<string, Record<string, number>>

/**
 * Cuántas asignaciones tiene cada SKU, contadas de lo que Google reporta.
 *
 * Puro: recibe el mapa y devuelve el conteo. Todo lo que decide el módulo de Licencias sobre
 * consumo sale de acá, así que se prueba sin red. Las asignaciones sin `skuId` (`null`: es lo que
 * guarda `asignacionesDeTenant` cuando Google no manda el id) no se pueden atribuir a ninguna
 * licencia, así que no cuentan.
 */
export function contarPorSku(asignaciones: Map<string, SkuAsignado>): Map<string, number> {
  const cuenta = new Map<string, number>()
  for (const { skuId } of asignaciones.values()) {
    if (!skuId) continue
    cuenta.set(skuId, (cuenta.get(skuId) ?? 0) + 1)
  }
  return cuenta
}

/**
 * Los SKU que se ofrecen para asignar: la UNIÓN de lo que Google reporta y de lo que el operador
 * declaró en el módulo de Licencias.
 *
 * Con sólo la primera fuente, un SKU que nadie tiene todavía no aparece: la empresa compra diez
 * puestos de un plan nuevo y el selector sale vacío, justo cuando hay que asignarlos. La segunda
 * fuente (los `google_sku_id` de las licencias del portal) cubre ese hueco.
 *
 * Deduplica por `skuId`. Para el nombre manda el de Google; si Google no lo trae (`''`), cae al que
 * escribió el operador, que es el que va a reconocer en pantalla. Lo que no tiene id se descarta
 * venga de donde venga: una opción de menú sin valor no se puede asignar.
 */
export function unirSkus(
  deGoogle: { skuId: string | null; skuName: string }[],
  delPortal: { skuId: string | null; skuName: string }[],
): SkuConocido[] {
  const porId = new Map<string, SkuConocido>()
  // Google primero: el que llega antes fija el nombre, y el siguiente sólo lo completa si venía vacío.
  for (const { skuId, skuName } of [...deGoogle, ...delPortal]) {
    if (!skuId) continue
    const actual = porId.get(skuId)
    if (!actual) porId.set(skuId, { skuId, skuName })
    else if (!actual.skuName && skuName) actual.skuName = skuName
  }
  return [...porId.values()]
}

/**
 * El consumo que se le muestra a una licencia, o `null` si no hay nada que mostrar.
 *
 * `null` y no `0`, a propósito: "0 de 10 asignadas" se leería como "nadie la usa", y lo que pasa
 * en estos casos es otra cosa — no tenemos el dato:
 * - la licencia no tiene SKU (Adobe, Microsoft): no es de Google;
 * - el SKU no aparece en el conteo: Google no lo reporta porque nadie lo tiene todavía;
 * - la empresa no figura: no tiene Workspace conectado, o Google no contestó.
 */
export function consumoDeLicencia(
  consumo: ConsumoPorEmpresa,
  licencia: { empresa_id: string; google_sku_id: string | null },
): number | null {
  const { empresa_id: empresa, google_sku_id: sku } = licencia
  if (!sku) return null
  // `Object.hasOwn` y no `consumo[empresa]?.[sku]`: el SKU es texto libre (el formulario deja
  // escribir cualquiera) y un objeto plano hereda `constructor`, `toString`, `__proto__`… Un SKU
  // llamado `constructor` devolvía la función `Object`, y la vista la pintaba como si fuera un número.
  if (!Object.hasOwn(consumo, empresa)) return null
  const deLaEmpresa = consumo[empresa]
  return Object.hasOwn(deLaEmpresa, sku) ? deLaEmpresa[sku] : null
}
