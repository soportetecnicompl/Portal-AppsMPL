import 'server-only'
import { JWT } from 'google-auth-library'
import { normalizarLlavePrivada, SCOPE_CALENDARIO, SCOPES_ADMIN } from './llave'
import type { TenantGoogle } from './tipos'

/**
 * El token de acceso de un tenant.
 *
 * Una sola service account sirve a todos los tenants: lo que cambia entre uno y otro es a QUIÉN se
 * hace pasar (`subject`), y el token que sale solo sirve para ese dominio y esa persona. Por eso la
 * caché se indexa por el correo suplantado y no por empresa.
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

/**
 * El correo a suplantar, normalizado, o `null` si no es una cuenta del dominio del tenant.
 *
 * Un solo `@`, parte local sin espacios y dominio EXACTO: un subdominio o un dominio que solo
 * termina igual (`otrompl.hn`) no pasan, porque la llave suplantaría a alguien de otro tenant.
 */
function correoDelDominio(subject: string, dominio: string): string | null {
  const correo = subject.trim().toLowerCase()
  const partes = correo.split('@')
  if (partes.length !== 2) return null
  const [local, dom] = partes
  if (!local || /\s/.test(local)) return null
  return dom === dominio.trim().toLowerCase() ? correo : null
}

/**
 * Sin `subject`: suplanta a `admin_subject` con los scopes de administración (directorio y
 * licencias), como siempre.
 *
 * Con `subject`: suplanta a ESE correo (un colaborador, para su calendario personal, o el admin,
 * para el compartido) y pide solo el scope de Calendar. Tiene que ser una cuenta del dominio del
 * tenant; si no, lanza sin pedir nada y sin repetir el correo en el mensaje.
 *
 * La caché se indexa por correo suplantado Y por propósito: el admin con y sin `subject` recibe
 * tokens con scopes distintos y no pueden compartir entrada.
 */
export async function tokenPara(tenant: TenantGoogle, subject?: string): Promise<string> {
  let suplantado = tenant.admin_subject
  let scopes: string[] = [...SCOPES_ADMIN]
  let clave = tenant.admin_subject
  if (subject !== undefined) {
    const correo = correoDelDominio(subject, tenant.dominio)
    if (!correo) {
      throw new Error(`Solo se puede suplantar una cuenta de ${tenant.dominio}.`)
    }
    suplantado = correo
    scopes = [SCOPE_CALENDARIO]
    clave = `calendario:${correo}`
  }

  const vigente = tokenVigente(cache.get(clave), Date.now())
  if (vigente) return vigente

  const correo = process.env.GOOGLE_SA_EMAIL?.trim()
  if (!correo) {
    throw new Error('Falta GOOGLE_SA_EMAIL. Cargala en Vercel y en .env.local.')
  }

  const jwt = new JWT({
    email: correo,
    key: normalizarLlavePrivada(process.env.GOOGLE_SA_PRIVATE_KEY),
    scopes,
    subject: suplantado,
  })

  const { access_token, expiry_date } = await jwt.authorize()
  if (!access_token) {
    throw new Error(
      subject === undefined
        ? `Google no devolvió un token para ${tenant.dominio}. Verificá que ${tenant.admin_subject} sea admin de ese dominio y que la delegación esté autorizada.`
        : `Google no devolvió un token de Calendar para ${tenant.dominio}. Verificá que la delegación autorice el scope de Calendar.`,
    )
  }

  cache.set(clave, {
    token: access_token,
    expira: expiry_date ?? Date.now() + 3_600_000,
  })
  return access_token
}
