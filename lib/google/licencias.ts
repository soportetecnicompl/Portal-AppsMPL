import 'server-only'
import { tokenPara } from './cliente'
import type { TenantGoogle } from './tipos'

/**
 * Qué licencia tiene cada quien.
 *
 * ── Los dos límites de la Licensing API, verificados ──
 * 1. No hay método "licencias de este usuario": `get` exige el SKU y los listados son por producto.
 *    Por eso se trae TODO el producto de una vez y se indexa en memoria.
 * 2. No hay forma de saber cuántos asientos se compraron: la API informa asignaciones, no
 *    inventario. Entonces "licencias pagadas sin dueño" NO se puede calcular, y no se promete.
 *    Lo que sí cuesta plata y sí se puede ver es "licencia asignada a alguien que ya se fue".
 */

const BASE = 'https://licensing.googleapis.com/apps/licensing/v1'
const PRODUCTO = 'Google-Apps'
const TTL_MS = 5 * 60_000

/**
 * Lo que Google sabe de la licencia de una persona.
 *
 * `skuId` es `null` cuando la respuesta no lo trae: se modela así, y no con una cadena vacía, para que
 * el tipo obligue a cada consumidor a decidir qué hace sin id (si no, `''` pasa por válido).
 * `skuName` es sólo para mostrar, y cae a `''`.
 */
export interface SkuAsignado {
  skuId: string | null
  skuName: string
}

interface EntradaCache {
  mapa: Map<string, SkuAsignado>
  expira: number
}

const cache = new Map<string, EntradaCache>()

/**
 * Los SKUs que se pueden ofrecer para asignar, derivados de las asignaciones existentes.
 *
 * No hay API que diga qué SKUs compraste (§7.2), pero un SKU que aparece en una asignación es,
 * por definición, uno que tenés. Se descartan las asignaciones sin id: no se puede asignar un SKU
 * cuyo id no conocemos, y una opción de menú sin valor no sirve para nada.
 */
export function skusAsignables(asignaciones: Map<string, SkuAsignado>): { skuId: string; skuName: string }[] {
  const porId = new Map<string, { skuId: string; skuName: string }>()
  for (const { skuId, skuName } of asignaciones.values()) {
    if (!skuId || porId.has(skuId)) continue
    porId.set(skuId, { skuId, skuName })
  }
  return [...porId.values()]
}

/** Solo para los tests. */
export function limpiarCacheDeLicencias(): void {
  cache.clear()
}

/**
 * Correo en minúsculas → SKU asignado (`skuId` para contar consumo por licencia, `skuName` para
 * mostrarlo). Si la API no trae el id queda `null`; si no trae el nombre, `''`.
 *
 * Nunca lanza: si la API de licencias no responde, devuelve un mapa vacío. La licencia es un dato
 * accesorio de la ficha y del panel, y ninguno de los dos puede caerse por ella.
 */
export async function asignacionesDeTenant(tenant: TenantGoogle): Promise<Map<string, SkuAsignado>> {
  const guardada = cache.get(tenant.admin_subject)
  if (guardada && guardada.expira > Date.now()) return guardada.mapa

  const mapa = new Map<string, SkuAsignado>()

  try {
    const token = await tokenPara(tenant)
    let pageToken: string | undefined

    do {
      const params = new URLSearchParams({ customerId: 'my_customer', maxResults: '1000' })
      if (pageToken) params.set('pageToken', pageToken)

      const respuesta = await fetch(`${BASE}/product/${PRODUCTO}/users?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!respuesta.ok) break

      // A propósito NO se usa `AsignacionLicencia`: ese tipo declara `productId` y `skuId` como
      // obligatorios, y acá se leen sólo tres campos y ninguno está garantizado.
      // Declarar de más sería afirmar sobre la respuesta cosas que este código nunca mira ni valida.
      const pagina = (await respuesta.json()) as {
        items?: { userId?: string; skuId?: string; skuName?: string }[]
        nextPageToken?: string
      }
      for (const item of pagina.items ?? []) {
        // Un item sin dueño no sirve para indexar; saltarlo, no dejar que rompa el bucle y se
        // pierda el resto de la página (el mapa parcial quedaría cacheado 5 minutos).
        if (!item.userId) continue
        mapa.set(item.userId.toLowerCase(), { skuId: item.skuId ?? null, skuName: item.skuName ?? '' })
      }
      pageToken = pagina.nextPageToken
    } while (pageToken)
  } catch (e) {
    // Se devuelve lo que se haya juntado, aunque sea nada — este módulo NUNCA lanza.
    // Pero tampoco puede callarse: sin este renglón, "nadie tiene licencia" y "no pudimos
    // preguntar" se ven exactamente igual en la pantalla, y no hay forma de distinguirlos.
    console.error('[google] no se pudieron leer las licencias', {
      dominio: tenant.dominio,
      message: (e as Error).message,
    })
  }

  cache.set(tenant.admin_subject, { mapa, expira: Date.now() + TTL_MS })
  return mapa
}
