import NextAuth from "next-auth"
import { decidirIngreso, dominiosPermitidos, normalizarCorreo } from "@/lib/auth/acceso"
import { accesoPruebasActivo, entornoDelProceso, rechazarPorProveedor } from "@/lib/auth/acceso-pruebas"
import { construirProveedores } from "@/lib/auth/proveedores"

/**
 * La puerta de entrada. Entra quien está en un dominio propio, o quien fue INVITADO y sigue activo.
 *
 * La decisión vive en `lib/auth/acceso.ts`, que es puro y está probado. Acá sólo se consigue el
 * dato que le falta —la fila de `portal_users`— y se le pregunta.
 *
 * ── Por qué invitación y no abrir dominios ──
 * Con varias empresas del grupo en dominios distintos, la salida obvia sería agregarlos todos a la
 * lista. Abrir un dominio deja entrar a cualquiera que hoy o mañana tenga una dirección en él;
 * invitar a una persona no cuesta un paso extra, porque para darle acceso a un portal hay que
 * crearle su fila en `portal_users` de todos modos. Ver el bloque de `lib/auth/acceso.ts`.
 *
 * ── El import de Supabase es DINÁMICO, y por eso ──
 * `proxy.ts` importa este archivo y corre en CADA petición. Un import estático del cliente de
 * Supabase lo metería en ese bundle para siempre, cuando sólo hace falta durante el callback de
 * OAuth, que ocurre una vez por inicio de sesión.
 *
 * ── El acceso de pruebas SOLO LOCAL ──
 * `construirProveedores` devuelve exactamente `[Google]` salvo que `accesoPruebasActivo` dé true
 * (variable explícita, fuera de producción, fuera de Vercel y con la base de Supabase en esta
 * máquina). Sólo entonces agrega el provider de credenciales para los usuarios `@prueba.local`.
 * Ver `lib/auth/acceso-pruebas.ts` y `docs/pruebas-local.md`.
 */
const DOMINIOS = dominiosPermitidos(process.env.AUTH_DOMINIOS_PERMITIDOS)
const ACCESO_PRUEBAS = accesoPruebasActivo(entornoDelProceso())

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: construirProveedores(entornoDelProceso()),
  callbacks: {
    async signIn({ user, account }) {
      const email = normalizarCorreo(user.email)

      // Antes que nada, lo que depende del proveedor: un correo @prueba.local NUNCA entra con
      // Google, y las credenciales sólo valen con el acceso de pruebas encendido y un correo de la
      // lista cerrada. Esto sólo RESTA: si no rechaza, sigue la regla de siempre.
      if (rechazarPorProveedor(account?.provider, email, ACCESO_PRUEBAS)) return false

      // Camino rápido: dominio propio, sin tocar la base. Conserva exactamente el comportamiento
      // que tenía el portal antes de esto, incluido el empleado nuevo que aún no tiene fila.
      if (decidirIngreso(email, DOMINIOS, null).ok) return true

      try {
        const { getPortalUserByEmail } = await import("@/lib/portal-admin/queries")
        const usuario = await getPortalUserByEmail(email)
        return decidirIngreso(email, DOMINIOS, usuario ? { active: usuario.active } : null).ok
      } catch {
        // Si la consulta falla, NO se deja entrar. Un fallo de red o de esquema en la puerta de
        // autenticación no puede convertirse en "pasá": es la única forma de fallar que importa acá.
        return false
      }
    },
  },
  pages: {
    signIn: "/",
    error: "/",
  },
})
