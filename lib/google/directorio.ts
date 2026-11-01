import 'server-only'
import { tokenPara } from './cliente'
import { leerFallo, traducirError } from './errores'
import type { TenantGoogle, UsuarioGoogle } from './tipos'

const BASE = 'https://admin.googleapis.com/admin/directory/v1'

/** Un fallo de Google ya traducido, que conserva el status para quien quiera decidir con él. */
export class ErrorGoogle extends Error {
  constructor(public readonly status: number, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorGoogle'
  }
}

async function pedir<T>(
  tenant: TenantGoogle,
  ruta: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await tokenPara(tenant)
  const respuesta = await fetch(`${BASE}${ruta}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })

  if (!respuesta.ok) {
    const cuerpo = await respuesta.json().catch(() => null)
    const fallo = leerFallo(respuesta.status, cuerpo)
    throw new ErrorGoogle(respuesta.status, traducirError(fallo, tenant.dominio))
  }

  return (await respuesta.json().catch(() => ({}))) as T
}

/** El correo va en la ruta: hay que escaparlo o la arroba rompe la URL. */
const ruta = (correo: string) => `/users/${encodeURIComponent(correo)}`

export interface DatosAlta {
  correo: string
  nombre: string
  apellido: string
  contrasena: string
  ou: string
  cambiarAlIngresar: boolean
}

export async function crearUsuario(tenant: TenantGoogle, datos: DatosAlta): Promise<UsuarioGoogle> {
  return pedir<UsuarioGoogle>(tenant, '/users', {
    method: 'POST',
    body: JSON.stringify({
      primaryEmail: datos.correo,
      name: { givenName: datos.nombre, familyName: datos.apellido },
      password: datos.contrasena,
      changePasswordAtNextLogin: datos.cambiarAlIngresar,
      orgUnitPath: datos.ou,
    }),
  })
}

/**
 * La cuenta, o `null` si no existe.
 *
 * El 404 no se propaga como error porque preguntar por una cuenta que no existe es la operación
 * NORMAL de la ficha del empleado: así es como se sabe que falta darla de alta.
 */
export async function obtenerUsuario(
  tenant: TenantGoogle,
  correo: string,
): Promise<UsuarioGoogle | null> {
  try {
    return await pedir<UsuarioGoogle>(tenant, ruta(correo))
  } catch (e) {
    if (e instanceof ErrorGoogle && e.status === 404) return null
    throw e
  }
}

/**
 * Todas las cuentas del tenant.
 *
 * `customer=my_customer` lo resuelve Google a partir del admin impersonado: así no hace falta
 * guardar el customer ID de cada tenant, y la lista incluye los dominios secundarios si los hay.
 *
 * Pagina hasta agotar `nextPageToken`. Leer una sola página haría que el panel de huérfanos
 * reporte como "empleado sin cuenta" a gente que sí la tiene.
 */
export async function listarUsuarios(tenant: TenantGoogle): Promise<UsuarioGoogle[]> {
  const todos: UsuarioGoogle[] = []
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({ customer: 'my_customer', maxResults: '500' })
    if (pageToken) params.set('pageToken', pageToken)

    const pagina = await pedir<{ users?: UsuarioGoogle[]; nextPageToken?: string }>(
      tenant,
      `/users?${params}`,
    )
    todos.push(...(pagina.users ?? []))
    pageToken = pagina.nextPageToken
  } while (pageToken)

  return todos
}

export type CambiosUsuario = Partial<{
  suspended: boolean
  password: string
  changePasswordAtNextLogin: boolean
}>

export async function actualizarUsuario(
  tenant: TenantGoogle,
  correo: string,
  cambios: CambiosUsuario,
): Promise<UsuarioGoogle> {
  return pedir<UsuarioGoogle>(tenant, ruta(correo), {
    method: 'PATCH',
    body: JSON.stringify(cambios),
  })
}

/**
 * Diez códigos de respaldo nuevos. INVALIDA los anteriores: hay que avisarlo en la pantalla
 * antes de apretar, porque si la persona los tenía guardados dejan de servir.
 */
export async function generarCodigos(tenant: TenantGoogle, correo: string): Promise<string[]> {
  await pedir(tenant, `${ruta(correo)}/verificationCodes/generate`, { method: 'POST' })
  const lista = await pedir<{ items?: { verificationCode: string }[] }>(
    tenant,
    `${ruta(correo)}/verificationCodes`,
  )
  return (lista.items ?? []).map(i => i.verificationCode)
}

export async function cerrarSesiones(tenant: TenantGoogle, correo: string): Promise<void> {
  await pedir(tenant, `${ruta(correo)}/signOut`, { method: 'POST' })
}
