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

const YA_TIENE_LA_LICENCIA = 'Esa persona ya tiene esa licencia asignada.'

/**
 * Traduce un fallo de Google para una operación de LICENCIA.
 *
 * NO delega en `traducirError` salvo para 401/403: ese traductor se escribió para operaciones de
 * CUENTA (alta, suspensión, códigos de respaldo) y en una licencia sus mensajes son falsos — un 412
 * hablaría de verificación en dos pasos, un 409 de que "ya existe una cuenta", un 404 de que la
 * cuenta no existe cuando puede ser el SKU. Por eso cada caso se dice en términos de licencia y
 * todo lo desconocido cae al texto crudo de Google: feo, pero cierto y se puede buscar.
 *
 * Se EXPORTA para que la lectura de asignaciones (`leerAsignacionesOFallar`, en `licencias.ts`)
 * traduzca igual que las dos escrituras: es la tercera operación de licencia, y con el traductor de
 * cuentas un 412 hablaba de dos pasos y un 404 de "esa cuenta no existe". Este archivo NO lleva
 * `'use server'`, así que exportar acá no abre ningún endpoint.
 */
export function traducirFalloDeLicencia(
  fallo: FalloGoogle,
  tenant: TenantGoogle,
  operacion: 'asignar' | 'quitar' | 'leer',
): string {
  // La delegación del dominio es el error real de un tenant sin configurar, y es el mismo mensaje
  // que en las cuentas: se reusa para que viva en un solo lugar.
  // Se le pasa SOLO el status: `traducirError` mira la razón antes que el status y un `duplicate`
  // acompañando a un 401/403 saldría como "ya existe una cuenta".
  if (fallo.status === 401 || fallo.status === 403) {
    return traducirError({ status: fallo.status, razon: '', mensaje: '' }, tenant.dominio)
  }

  if (operacion === 'asignar') {
    if (fallo.razon === 'duplicate') return YA_TIENE_LA_LICENCIA

    // No sabemos cuál de las dos es: el SKU se puede escribir a mano (campo "Otro") y un SKU mal
    // tipeado devuelve lo mismo que una cuenta inexistente. Se nombran las dos.
    if (fallo.status === 404) {
      return (
        `Google no encontró lo que se quiso asignar: o el SKU de la licencia no existe (o está mal ` +
        `escrito), o la cuenta no existe en ${tenant.dominio}. Revisá las dos cosas.`
      )
    }
  }

  return `Google respondió ${fallo.status}: ${fallo.mensaje || 'sin detalle'}`
}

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

  // Va ANTES del traductor: un 412 que no cumpla el criterio estrecho de arriba cae en
  // `traducirFalloDeLicencia`, y de ahí al texto crudo de Google.
  if (esRechazoPorSinPuestos(fallo)) throw new ErrorGoogle(fallo.status, SIN_PUESTOS)

  throw new ErrorGoogle(fallo.status, traducirFalloDeLicencia(fallo, tenant, 'asignar'))
}

/**
 * Quita la licencia. Devuelve `true` si QUITÓ algo y `false` si no había nada que quitar (el 404).
 *
 * Los dos casos son un éxito para quien pidió quitarla —el resultado deseado ya está—, pero NO son
 * el mismo hecho: quien escribe la bitácora de auditoría tiene que poder distinguirlos, porque un
 * renglón "licencia quitada" por algo que no existía es un hecho inventado. Por eso el 404 perdonado
 * no se devuelve como `undefined` igual que el éxito.
 */
export async function quitarLicencia(
  tenant: TenantGoogle,
  skuId: string,
  correo: string,
): Promise<boolean> {
  const respuesta = await pedir(
    tenant,
    `/product/${PRODUCTO}/sku/${skuId}/user/${encodeURIComponent(correo)}`,
    { method: 'DELETE' },
  )
  if (respuesta.ok) return true

  const cuerpo = await respuesta.json().catch(() => null)
  const fallo = leerFallo(respuesta.status, cuerpo)

  // Quitar una licencia que la persona no tiene es el resultado deseado, no un fallo: la acción
  // es idempotente a propósito, porque se la llama también desde la suspensión. Pero se devuelve
  // `false`: no se quitó nada, y la bitácora no puede decir que sí.
  if (fallo.status === 404) return false

  throw new ErrorGoogle(fallo.status, traducirFalloDeLicencia(fallo, tenant, 'quitar'))
}
