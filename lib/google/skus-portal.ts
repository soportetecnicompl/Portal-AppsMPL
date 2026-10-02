import type { ClienteConAmbito } from '@/lib/empresas/cliente'
import type { SkuConocido } from './consumo'

/**
 * Los SKU de Google que el operador declaró en las licencias de UNA empresa.
 *
 * Es la segunda fuente del selector "Licencia a asignar" de la ficha (la primera es lo que Google
 * reporta). Recibe el cliente con ámbito: `licenses` lleva `empresa_id` y no hay RLS, así que el
 * filtro vive en TypeScript y esta consulta pasa por la única puerta a esas tablas.
 *
 * El `.eq('empresa_id', …)` es ADEMÁS del ámbito, no en su lugar: en consolidado el ámbito alcanza
 * a varias empresas, y la ficha de un empleado de AISA no debe ofrecer lo que sólo existe en el
 * tenant de MPL.
 *
 * Es un dato accesorio: si la consulta falla, devuelve `[]` y se ofrece sólo lo que Google reporta.
 * Tragarse el error es correcto acá y sería un error en el camino de escritura.
 */
export async function skusDeLicenciasDeEmpresa(
  db: Pick<ClienteConAmbito, 'tabla'>,
  empresaId: string,
): Promise<SkuConocido[]> {
  const { data, error } = await db.tabla('licenses', 'name,google_sku_id').eq('empresa_id', empresaId)
  if (error) {
    console.error('[google] no se pudieron leer los SKU de las licencias del portal', { message: error.message })
    return []
  }

  const skus: SkuConocido[] = []
  for (const fila of (data ?? []) as { name: string; google_sku_id: string | null }[]) {
    const skuId = fila.google_sku_id?.trim()
    if (!skuId) continue
    skus.push({ skuId, skuName: fila.name })
  }
  return skus
}
