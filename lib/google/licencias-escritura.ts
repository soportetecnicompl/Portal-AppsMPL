import 'server-only'
import { tokenPara } from './cliente'
import { leerFallo, traducirError, type FalloGoogle } from './errores'
import { ErrorGoogle } from './directorio'
import type { TenantGoogle } from './tipos'

/**
 * Escribir asignaciones de licencia en Google.
 *
 * Vive aparte de `licencias.ts` a propósito: ese módulo tiene como contrato NO LANZAR NUNCA,
 * porque la licencia es un dato accesorio de la ficha y del panel. Estas dos son acciones que el
 * operador pidió, y su fallo tiene que llegar a la pantalla.
 *
 * El `skuId` es obligatorio y NO anulable: en la lectura Google a veces no manda el id, pero para
 * escribir hace falta uno concreto, y quien llama es quien resuelve ese caso.
 */

const BASE = 'https://licensing.googleapis.com/apps/licensing/v1'
const PRODUCTO = 'Google-Apps'

/**
 * Cómo se reconoce el rechazo de Google por falta de asientos: status Y razón. AMBAS cosas están
 * SIN VERIFICAR contra Google real: son una suposición (se espera 412 con `conditionNotMet`), no un
 * dato observado. Se comprueban en la verificación manual (Task 14), provocando el caso con un plan
 * sin asientos libres. Si los valores reales son otros, se corrigen ACÁ y en ningún otro lugar: la
 * decisión se toma únicamente en `esRechazoPorSinPuestos`.
 *
 * Se exige también la razón porque el 412 NO significa una sola cosa: `traducirError` ya lo lee como
 * "falta la verificación en dos pasos". Decidir sólo por status haría que cualquier 412 saliera como
 * "no quedan puestos", una explicación segura de sí misma y falsa que manda al operador a contar
 * asientos por un problema ajeno. Se falla CERRADO: si la suposición es incorrecta y no matchea, el
 * operador ve el texto traducido o el crudo de Google (feo, pero cierto y buscable).
 */
const STATUS_SIN_PUESTOS = 412
const RAZON_SIN_PUESTOS = 'conditionNotMet'

/** Única función que decide si un fallo de Google significa "no quedan puestos". */
function esRechazoPorSinPuestos(fallo: FalloGoogle): boolean {
  return fallo.status === STATUS_SIN_PUESTOS && fallo.razon === RAZON_SIN_PUESTOS
}

/**
 * El total de puestos del portal es DECLARADO por el operador: no hay API que diga cuántos se
 * compraron (§7.2). Así que cuando Google rechaza por falta de puestos, la causa más probable es
 * que ese número haya quedado viejo — y decirlo ahorra una hora de buscar en el lugar equivocado.
 */
const SIN_PUESTOS =
  'Google rechazó la asignación: no quedan puestos de esa licencia. El total que figura en el ' +
  'portal lo cargaste vos y puede estar desactualizado — revisá en la consola de Google cuántos ' +
  'tenés contratados y corregí el total de la licencia.'

async function pedir(tenant: TenantGoogle, ruta: string, init: RequestInit): Promise<Response> {
  const token = await tokenPara(tenant)
  return fetch(`${BASE}${ruta}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
}

export async function asignarLicencia(
  tenant: TenantGoogle,
  skuId: string,
  correo: string,
): Promise<void> {
  const respuesta = await pedir(tenant, `/product/${PRODUCTO}/sku/${skuId}/user`, {
    method: 'POST',
    body: JSON.stringify({ userId: correo }),
  })
  if (respuesta.ok) return

  const cuerpo = await respuesta.json().catch(() => null)
  const fallo = leerFallo(respuesta.status, cuerpo)

  // Va ANTES del traductor genérico: `traducirError` interpreta el 412 como "falta la verificación
  // en dos pasos" (pensado para los códigos de respaldo), y acá diría algo falso. Un 412 que no
  // cumpla el criterio estrecho de arriba sí cae en ese traductor: es lo que se quiere.
  if (esRechazoPorSinPuestos(fallo)) throw new ErrorGoogle(fallo.status, SIN_PUESTOS)

  throw new ErrorGoogle(fallo.status, traducirError(fallo, tenant.dominio))
}

export async function quitarLicencia(
  tenant: TenantGoogle,
  skuId: string,
  correo: string,
): Promise<void> {
  const respuesta = await pedir(
    tenant,
    `/product/${PRODUCTO}/sku/${skuId}/user/${encodeURIComponent(correo)}`,
    { method: 'DELETE' },
  )
  if (respuesta.ok) return

  const cuerpo = await respuesta.json().catch(() => null)
  const fallo = leerFallo(respuesta.status, cuerpo)

  // Quitar una licencia que la persona no tiene es el resultado deseado, no un fallo: la acción
  // es idempotente a propósito, porque se la llama también desde la suspensión.
  if (fallo.status === 404) return

  throw new ErrorGoogle(fallo.status, traducirError(fallo, tenant.dominio))
}
