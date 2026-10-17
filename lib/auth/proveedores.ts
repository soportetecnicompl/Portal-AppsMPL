import Google from 'next-auth/providers/google'
import Credentials from 'next-auth/providers/credentials'
import type { Provider } from 'next-auth/providers'
import {
  accesoPruebasActivo,
  autorizarUsuarioDePrueba,
  entornoDelProceso,
  type EntornoAccesoPruebas,
} from './acceso-pruebas'

/**
 * Los proveedores de inicio de sesión del portal.
 *
 * En producción —y en cualquier entorno donde `accesoPruebasActivo` dé false— es exactamente
 * `[Google]`, el mismo arreglo que tenía `auth.ts` antes. El provider de credenciales del acceso
 * de pruebas SOLO se construye detrás del guard: si el guard está apagado, no existe en el proceso
 * y `/api/auth/callback/credentials` no tiene a quién llamar.
 *
 * Vive fuera de `auth.ts` para poder probar el arreglo sin inicializar NextAuth. Un test
 * estructural fija además que `auth.ts` no construye proveedores por su cuenta.
 */
export function construirProveedores(env: EntornoAccesoPruebas): Provider[] {
  if (!accesoPruebasActivo(env)) return [Google]

  return [
    Google,
    Credentials({
      id: 'credentials',
      name: 'Acceso de pruebas (solo local)',
      credentials: { email: { label: 'Correo de prueba', type: 'email' } },
      // El guard se vuelve a evaluar en cada intento, con el entorno del momento: no se confía en
      // que el proceso siga siendo el mismo que lo registró.
      authorize: credenciales =>
        autorizarUsuarioDePrueba(credenciales?.email, entornoDelProceso(), async email => {
          // Import dinámico por el mismo motivo que en `auth.ts`: el proxy importa este módulo en
          // cada petición y el cliente de Supabase sólo hace falta al iniciar sesión.
          const { getPortalUserByEmail } = await import('@/lib/portal-admin/queries')
          return getPortalUserByEmail(email)
        }),
    }),
  ]
}
