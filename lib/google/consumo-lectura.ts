import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import type { ITManagerRole } from '@/lib/it-manager/permissions'
import { puedeGoogle } from './permisos'
import { tenantsDeEmpresas } from './tenants'
import { asignacionesDeTenant, skusAsignables } from './licencias'
import { contarPorSku, unirSkus, type ConsumoPorEmpresa, type SkuConocido } from './consumo'

// Sin 'use server' a propósito: exportar algo de un módulo con esa directiva lo vuelve una Server
// Action pública, invocable por POST. Esto lo llaman las páginas (servidor) y nada más.

/** Lo que devuelve la lectura: el consumo por empresa y los SKU que Google ofrece. */
export interface ConsumoLeido {
  consumo: ConsumoPorEmpresa
  skusConocidos: SkuConocido[]
}

/** Cuánto se espera a Google antes de seguir sin su dato. */
export const TIEMPO_MAXIMO_MS = 4000

/**
 * Lo que Google reporta del consumo de licencias, listo para pasárselo a una vista.
 *
 * Es el mismo cálculo que arma la página del módulo de Licencias, y lo piden todas las pantallas
 * que dicen cuántos puestos hay: Licencias, Renovaciones, Usuarios y el asistente de alta. La
 * decisión de qué cifra se muestra NO está acá sino en `usoDeLicencia`; esto sólo lee.
 *
 * ── Es un dato ACCESORIO: nunca lanza ──
 * Usa la lectura tolerante y con caché de 5 minutos (`asignacionesDeTenant`), no la estricta del
 * camino de escritura (`leerAsignacionesOFallar`). Si Google no contesta, o la consulta de tenants
 * falla, devuelve el consumo vacío y la pantalla cae al conteo interno etiquetándolo: ninguna de las
 * pantallas que lo piden puede caerse, ni quedar sin poder asignar una licencia, por no haber
 * podido leer Google. Se deja una línea en el log para que "Google no contestó" no se vea igual que
 * "nadie tiene licencias".
 *
 * ── Por empresa, nunca sumando tenants ──
 * El mismo SKU puede existir en dos tenants; sumarlos le mostraría a una empresa el consumo de la
 * otra. Si falla la lectura de CUALQUIER tenant se descarta todo y no se devuelve un conteo a
 * medias: un conteo parcial de Google es peor que el del portal con su etiqueta.
 *
 * ── También si Google se CUELGA ──
 * La lectura de Google no tiene tope propio de tiempo. Sin uno, una API que no contesta dejaría la
 * pantalla esperando hasta que la plataforma la corte: a los `TIEMPO_MAXIMO_MS` se da por no
 * contestada y se sigue sin ella (la lectura sigue en segundo plano y deja su resultado en la caché
 * para la próxima apertura).
 *
 * El `viewer` no ve nada de Google, ni siquiera de lectura (§6 del diseño): para él ni se pregunta.
 */
export async function leerConsumoGoogle(
  rol: ITManagerRole,
  ambito: Ambito,
): Promise<ConsumoLeido> {
  if (!puedeGoogle(rol, 'ver')) return { consumo: {}, skusConocidos: [] }

  let temporizador: ReturnType<typeof setTimeout> | undefined
  const sinRespuesta = new Promise<ConsumoLeido>(resolver => {
    temporizador = setTimeout(() => {
      console.error('[google] el consumo de licencias no respondió a tiempo', { milisegundos: TIEMPO_MAXIMO_MS })
      resolver({ consumo: {}, skusConocidos: [] })
    }, TIEMPO_MAXIMO_MS)
  })
  try {
    return await Promise.race([leer(ambito), sinRespuesta])
  } finally {
    clearTimeout(temporizador)
  }
}

/** Nunca rechaza: lo que falle acá se vuelve vacío. */
async function leer(ambito: Ambito): Promise<ConsumoLeido> {
  try {
    const consumo: ConsumoPorEmpresa = {}
    let skusConocidos: SkuConocido[] = []
    const empresaIds = ambito.tipo === 'una' ? [ambito.empresaId] : ambito.empresaIds
    const tenants = await tenantsDeEmpresas(empresaIds)
    for (const tenant of tenants) {
      const asignaciones = await asignacionesDeTenant(tenant)
      consumo[tenant.empresa_id] = Object.fromEntries(contarPorSku(asignaciones))
      skusConocidos = unirSkus(skusConocidos, skusAsignables(asignaciones))
    }
    return { consumo, skusConocidos }
  } catch (e) {
    console.error('[google] no se pudo calcular el consumo de licencias', { message: (e as Error).message })
    return { consumo: {}, skusConocidos: [] }
  }
}
