/**
 * El ACCESO DE PRUEBAS SOLO LOCAL: entrar al portal sin Google, como uno de ocho usuarios ficticios,
 * contra una base de Supabase que corre en Docker en la misma máquina.
 *
 * Módulo PURO: no toca la base ni la sesión. Toda la decisión de si existe o no está acá y probada
 * con una tabla de verdad, porque un login sin Google que se encendiera en producción sería una
 * puerta trasera al portal entero.
 *
 * ── Las cuatro condiciones, TODAS a la vez ──
 *   1. `ACCESO_PRUEBAS` es exactamente "1". Ni "true", ni " 1", ni "si".
 *   2. `NODE_ENV` no es "production". `next build` lo deja fijo en el bundle, así que un build de
 *      producción no lo puede encender aunque alguien ponga las otras tres.
 *   3. Ni `VERCEL` ni `VERCEL_ENV` están DEFINIDAS, con cualquier valor (incluso vacío). Vercel las
 *      pone en todos sus entornos: producción, preview y development.
 *   4. La URL de Supabase es de ESTA máquina: host exactamente `localhost`, `127.0.0.1` o `[::1]`,
 *      parseada con `new URL` (no con `startsWith`, que dejaría pasar `localhost.evil.com`), sin
 *      usuario ni clave (`http://localhost@evil.com` apunta a evil.com) y por http/https. Con una
 *      base remota —la de producción incluida— no hay forma de encenderlo.
 *
 * Si falla cualquiera, `auth.ts` NI REGISTRA el provider de credenciales y la pantalla de entrada
 * no muestra nada. No hay un "modo" escondido: el código del provider no existe en ese proceso.
 *
 * ── Defensa en profundidad ──
 * Aun encendido, `authorize` vuelve a evaluar el guard, sólo acepta los correos de la lista
 * cerrada (`USUARIOS_PRUEBA`, todos de `@prueba.local`) y exige que el correo exista como usuario
 * activo del portal en la base (que es la local, por la condición 4). Y en el camino de Google,
 * `@prueba.local` se rechaza SIEMPRE, encendido o no: esos usuarios nunca entran con Google.
 *
 * ── Lo que NO cambia ──
 * `decidirIngreso` y `dominiosPermitidos` (`./acceso`) quedan exactamente como estaban: el dominio
 * de pruebas no se agrega a ninguna lista. Un usuario de prueba entra por el mismo camino que un
 * invitado —tiene fila activa en `portal_users`— y sólo porque esa fila existe en la base local.
 */

import { dominioDe, normalizarCorreo } from './acceso'

/** El dominio de los usuarios ficticios. `.local` no es un TLD público: nadie tiene casillas ahí. */
export const DOMINIO_PRUEBAS = 'prueba.local'

export interface UsuarioPrueba {
  /** El `portal_users.id` FIJO con que lo crea `supabase/seed-pruebas.sql`. */
  id: string
  email: string
  nombre: string
  /** Lo que se le muestra a quien prueba: qué rol tiene y qué debería ver. */
  descripcion: string
}

/**
 * La lista CERRADA. Un correo que no está acá no entra por credenciales, aunque sea del dominio de
 * pruebas y aunque exista en la base. Debe coincidir con `supabase/seed-pruebas.sql`.
 */
export const USUARIOS_PRUEBA: readonly UsuarioPrueba[] = [
  { id: '90000000-0000-4000-8000-000000000001', email: 'admin@prueba.local', nombre: 'Admin RRHH', descripcion: 'admin_rrhh · todas las empresas' },
  { id: '90000000-0000-4000-8000-000000000002', email: 'analista@prueba.local', nombre: 'Analista RRHH', descripcion: 'analista_rrhh · todas, sin aprobar' },
  { id: '90000000-0000-4000-8000-000000000003', email: 'jefatura@prueba.local', nombre: 'Jefatura', descripcion: 'jefatura · su equipo (colab1, colab2)' },
  { id: '90000000-0000-4000-8000-000000000004', email: 'colab1@prueba.local', nombre: 'Colaborador 1', descripcion: 'colaborador · lo propio' },
  { id: '90000000-0000-4000-8000-000000000005', email: 'colab2@prueba.local', nombre: 'Colaborador 2', descripcion: 'colaborador · lo propio' },
  { id: '90000000-0000-4000-8000-000000000006', email: 'auditor@prueba.local', nombre: 'Auditor', descripcion: 'auditor · todo, solo lectura' },
  { id: '90000000-0000-4000-8000-000000000007', email: 'superadmin@prueba.local', nombre: 'Super admin', descripcion: 'super admin · sin ficha; edita receptores de casos' },
  { id: '90000000-0000-4000-8000-000000000008', email: 'receptor@prueba.local', nombre: 'Receptor de casos', descripcion: 'colaborador · receptor de casos en MPL' },
] as const

/** Las únicas variables que mira el guard. */
export interface EntornoAccesoPruebas {
  ACCESO_PRUEBAS?: string
  NODE_ENV?: string
  VERCEL?: string
  VERCEL_ENV?: string
  NEXT_PUBLIC_SUPABASE_URL?: string
  SUPABASE_URL?: string
}

/**
 * Las variables del proceso, leídas UNA por UNA con su nombre literal. No se pasa `process.env`
 * entero: Next reemplaza `process.env.NODE_ENV` y las `NEXT_PUBLIC_*` en el bundle sólo cuando se
 * escriben así, y es justamente ese reemplazo el que impide encender esto en un build de producción.
 */
export function entornoDelProceso(): EntornoAccesoPruebas {
  return {
    ACCESO_PRUEBAS: process.env.ACCESO_PRUEBAS,
    NODE_ENV: process.env.NODE_ENV,
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_URL: process.env.SUPABASE_URL,
  }
}

const HOSTS_LOCALES = ['localhost', '127.0.0.1', '[::1]']

/**
 * Si la URL apunta a esta máquina. Ver la condición 4 del bloque de arriba.
 *
 * `URL.hostname` ya viene en minúsculas y con los corchetes de IPv6. Las formas abreviadas de IPv4
 * (`http://127.1`) las normaliza el parser a `127.0.0.1`, que sigue siendo local.
 */
export function esUrlLocal(crudo: string | null | undefined): boolean {
  if (typeof crudo !== 'string' || crudo.trim() === '') return false
  let url: URL
  try {
    url = new URL(crudo)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.username !== '' || url.password !== '') return false
  return HOSTS_LOCALES.includes(url.hostname)
}

/** Las cuatro condiciones. Si se agrega una, se agrega a la tabla de verdad del test. */
export function accesoPruebasActivo(env: EntornoAccesoPruebas): boolean {
  if (env.ACCESO_PRUEBAS !== '1') return false
  if (env.NODE_ENV === 'production') return false
  if (env.VERCEL !== undefined || env.VERCEL_ENV !== undefined) return false
  if (!esUrlLocal(env.NEXT_PUBLIC_SUPABASE_URL)) return false
  // Si el servidor tuviera otra URL además de la pública, también tiene que ser local.
  if (env.SUPABASE_URL !== undefined && !esUrlLocal(env.SUPABASE_URL)) return false
  return true
}

/** Si el correo es uno de la lista cerrada. Normaliza como `portal_users.email`. */
export function esCorreoDePrueba(email: string | null | undefined): boolean {
  const limpio = normalizarCorreo(email)
  return USUARIOS_PRUEBA.some(u => u.email === limpio)
}

/**
 * Lo que `signIn` de `auth.ts` rechaza ANTES de la regla de siempre, según el proveedor.
 *
 *  - Google con un correo del dominio de pruebas: rechazo, siempre. Así ningún usuario de prueba
 *    entra con Google, ni en local ni en producción (donde además no tiene fila en la base).
 *  - Credenciales: sólo con el guard encendido y un correo de la lista cerrada.
 *  - Cualquier otro proveedor (o ninguno) con un correo de prueba: rechazo.
 *
 * Devolver `false` no deja entrar a nadie: sólo significa "seguí con `decidirIngreso`".
 */
export function rechazarPorProveedor(
  proveedor: string | null | undefined,
  email: string | null | undefined,
  activo: boolean,
): boolean {
  if (proveedor === 'credentials') return !activo || !esCorreoDePrueba(email)
  if (dominioDe(email) === DOMINIO_PRUEBAS) return true
  return false
}

export interface FilaUsuarioPortal {
  id: string
  email: string
  full_name?: string | null
  active: boolean
}

/**
 * El `authorize` del provider de credenciales, con la consulta inyectada para poder probarlo.
 *
 * Cualquier duda termina en `null`: guard apagado, correo fuera de la lista, usuario inexistente o
 * desactivado, una fila que no corresponde al correo pedido, una fila cuyo id no es el UUID fijo del
 * seed para ese correo, o la consulta que falla.
 */
export async function autorizarUsuarioDePrueba(
  emailCrudo: unknown,
  env: EntornoAccesoPruebas,
  buscarUsuario: (email: string) => Promise<FilaUsuarioPortal | null>,
): Promise<{ id: string; email: string; name: string } | null> {
  if (!accesoPruebasActivo(env)) return null
  if (typeof emailCrudo !== 'string') return null
  const email = normalizarCorreo(emailCrudo)
  if (!esCorreoDePrueba(email)) return null

  let fila: FilaUsuarioPortal | null
  try {
    fila = await buscarUsuario(email)
  } catch {
    return null
  }
  if (!fila || !fila.active) return null
  if (normalizarCorreo(fila.email) !== email) return null
  // Y la fila tiene que ser LA del seed: el UUID fijo de ese correo. Una fila con el mismo correo
  // creada por otro camino (a mano, por una invitación) no entra.
  const esperado = USUARIOS_PRUEBA.find(u => u.email === email)?.id
  const id = (fila.id ?? '').trim().toLowerCase()
  if (!esperado || id !== esperado) return null

  return { id, email, name: fila.full_name?.trim() || email }
}
