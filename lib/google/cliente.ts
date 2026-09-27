import 'server-only'
import { JWT } from 'google-auth-library'
import { normalizarLlavePrivada, SCOPES } from './llave'
import type { TenantGoogle } from './tipos'

/**
 * El token de acceso de un tenant.
 *
 * Una sola service account sirve a todos los tenants: lo que cambia entre uno y otro es a QUIÉN se
 * hace pasar (`subject`), y el token que sale solo sirve para ese dominio. Por eso la caché se
 * indexa por `admin_subject` y no por empresa.
 */

export interface EntradaCache {
  token: string
  /** Epoch en milisegundos. */
  expira: number
}

/** Margen de seguridad: un token que vence en menos de un minuto no se reusa. */
const MARGEN_MS = 60_000

const cache = new Map<string, EntradaCache>()

/** Decide si un token cacheado todavía sirve. Puro, para poder probar el margen. */
export function tokenVigente(entrada: EntradaCache | undefined, ahora: number): string | null {
  if (!entrada) return null
  return entrada.expira - ahora > MARGEN_MS ? entrada.token : null
}

/** Solo para los tests: vacía la caché entre casos. */
export function limpiarCacheDeTokens(): void {
  cache.clear()
}

export async function tokenPara(tenant: TenantGoogle): Promise<string> {
  const vigente = tokenVigente(cache.get(tenant.admin_subject), Date.now())
  if (vigente) return vigente

  const correo = process.env.GOOGLE_SA_EMAIL?.trim()
  if (!correo) {
    throw new Error('Falta GOOGLE_SA_EMAIL. Cargala en Vercel y en .env.local.')
  }

  const jwt = new JWT({
    email: correo,
    key: normalizarLlavePrivada(process.env.GOOGLE_SA_PRIVATE_KEY),
    scopes: [...SCOPES],
    subject: tenant.admin_subject,
  })

  const { access_token, expiry_date } = await jwt.authorize()
  if (!access_token) {
    throw new Error(
      `Google no devolvió un token para ${tenant.dominio}. Verificá que ${tenant.admin_subject} sea admin de ese dominio y que la delegación esté autorizada.`,
    )
  }

  cache.set(tenant.admin_subject, {
    token: access_token,
    expira: expiry_date ?? Date.now() + 3_600_000,
  })
  return access_token
}
