import { auth, signIn } from "@/auth"
import { AuthError } from "next-auth"
import { redirect } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { IsotipoMpl } from "@/components/logo-mpl"
import { AccesoPruebas } from "@/components/auth/acceso-pruebas"
import { USUARIOS_PRUEBA, accesoPruebasActivo, entornoDelProceso } from "@/lib/auth/acceso-pruebas"

interface LoginPageProps {
  searchParams: Promise<{ error?: string }>
}

/**
 * La pantalla de entrada, que es también la de error: `auth.ts` manda acá los fallos de OAuth.
 *
 * ── Por qué el mensaje NO dice "solo @mpl.hn" ──
 * Decía eso, para CUALQUIER error. Dos problemas: dejó de ser cierto cuando el portal pasó a
 * aceptar invitados de otros dominios, y sobre todo afirmaba una causa que esta pantalla no
 * conoce. Un fallo de configuración de Google, una consulta caída o un consentimiento rechazado
 * mostraban todos "usá tu correo corporativo" — y eso manda a buscar en la dirección equivocada.
 * Pasó de verdad, depurando el acceso de un contratista externo.
 *
 * Ahora se distingue `AccessDenied` —el único caso en que el portal SÍ sabe que fue la cuenta— del
 * resto, y para el resto se muestra el código crudo, que es lo que permite diagnosticarlo.
 */
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await auth()
  if (session) redirect("/portales")

  const { error } = await searchParams

  return (
    <main className="min-h-screen bg-gradient-brand-h flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 mb-4">
            <IsotipoMpl className="w-14 h-14 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-white tracking-tight">Portal MPL</h1>
          <p className="text-white/80 mt-2 text-sm">Acceso interno para colaboradores</p>
        </div>

        <div className="bg-ink-0 rounded-md shadow-12 p-8">
          {error && (
            <div className="bg-error-10 border border-error-100/20 rounded-sm p-4 mb-6 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-error-150 flex-shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
              <div>
                <p className="text-error-150 font-semibold text-sm">
                  {error === "AccessDenied" ? "Tu cuenta no tiene acceso" : "No se pudo iniciar sesión"}
                </p>
                <p className="text-error-100 text-sm mt-0.5">
                  {error === "AccessDenied" ? (
                    <>
                      Si sos de otra empresa del grupo, alguien de MPL tiene que invitarte antes de
                      que puedas entrar.
                    </>
                  ) : (
                    <>
                      Volvé a intentarlo. Si sigue pasando, mostrale este código a soporte:{" "}
                      <strong className="font-mono">{error}</strong>
                    </>
                  )}
                </p>
              </div>
            </div>
          )}

          <p className="text-ink-60 text-sm text-center mb-6">
            Inicia sesión con tu cuenta de Google
          </p>

          <form
            action={async () => {
              "use server"
              await signIn("google", { redirectTo: "/portales" })
            }}
          >
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-3 border-2 border-brand-20 rounded-sm px-6 py-3.5 text-brand-100 font-semibold hover:border-brand-60 hover:bg-brand-10 active:scale-[0.99] transition-all duration-150 cursor-pointer"
            >
              <GoogleIcon />
              Continuar con Google
            </button>
          </form>

          <p className="text-center text-xs text-ink-40 mt-5">
            Cuentas <span className="font-medium text-ink-60">@mpl.hn</span> o invitadas
          </p>

          {/* SOLO LOCAL. El guard se evalúa acá, en el servidor: apagado, no llega nada al HTML. */}
          <AccesoPruebas
            activo={accesoPruebasActivo(entornoDelProceso())}
            usuarios={USUARIOS_PRUEBA}
            accion={entrarComoUsuarioDePrueba}
          />
        </div>

        <p className="text-center text-white/50 text-xs mt-6">
          © {new Date().getFullYear()} MPL — Uso exclusivamente interno
        </p>
      </div>
    </main>
  )
}

/**
 * Inicia sesión como un usuario de prueba. SOLO LOCAL; ver `lib/auth/acceso-pruebas.ts`.
 *
 * Una server action es un endpoint que cualquiera puede invocar por POST, se muestre o no el
 * botón: por eso vuelve a evaluar el guard antes de nada. Y aunque no lo hiciera, con el guard
 * apagado el provider "credentials" no está registrado y `authorize` también lo evalúa.
 */
async function entrarComoUsuarioDePrueba(formData: FormData) {
  "use server"
  if (!accesoPruebasActivo(entornoDelProceso())) redirect("/")

  try {
    await signIn("credentials", { email: String(formData.get("email") ?? ""), redirectTo: "/portales" })
  } catch (e) {
    // El redirect de éxito también llega como excepción (NEXT_REDIRECT): sólo se atrapa el de auth.
    if (e instanceof AuthError) redirect(`/?error=${encodeURIComponent(e.type)}`)
    throw e
  }
}

function GoogleIcon() {
  return (
    <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
    </svg>
  )
}
