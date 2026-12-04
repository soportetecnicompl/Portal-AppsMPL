import { auth } from "@/auth"
import { NextResponse } from "next/server"

// Renombrado de `middleware` a `proxy` (convención de Next 16). El runtime de
// `proxy` es siempre nodejs; no usamos edge y next-auth v5 con sesión JWT
// funciona en nodejs, así que la puerta de autenticación se mantiene igual.

// Content-Security-Policy con nonce por petición (auditoría 2026-08-17, M1).
//
// ROLLOUT: se calibró en Report-Only (2026-08-21) navegando it-manager (scripts
// con nonce, realtime wss, avatar de Google) y /soporte, sin violaciones tras
// forzar render dinámico. Ahora en enforcing. Para volver a diagnosticar futuras
// violaciones sin romper, poner `true` temporalmente.
const CSP_REPORT_ONLY = false

function buildCsp(nonce: string): string {
  // Supabase: REST/Storage (https) y Realtime (wss). Derivamos el origen wss
  // del NEXT_PUBLIC_SUPABASE_URL para el WebSocket del canal de Broadcast.
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const supabaseWs = supabase.replace(/^https/, "wss")

  return [
    `default-src 'self'`,
    // strict-dynamic: solo corren los scripts con este nonce (los de Next lo
    // heredan) y lo que ellos carguen; ignora allowlists por host.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    // Estilos: Tailwind sirve CSS externo, pero next/image y React usan
    // atributos style inline → 'unsafe-inline' (bajo riesgo de XSS por estilos).
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: https://lh3.googleusercontent.com ${supabase}`.trim(),
    `font-src 'self'`,
    `connect-src 'self' ${supabase} ${supabaseWs}`.trim(),
    // Visor de PDF del expediente: iframe con un blob local, no un origen externo.
    `frame-src 'self' blob:`,
    `frame-ancestors 'none'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `upgrade-insecure-requests`,
  ].join("; ")
}

export default auth(function proxy(req) {
  const isAuthenticated = !!req.auth
  const { pathname } = req.nextUrl

  const nonce = crypto.randomUUID().replace(/-/g, "")
  const csp = buildCsp(nonce)
  const cspHeader = CSP_REPORT_ONLY
    ? "Content-Security-Policy-Report-Only"
    : "Content-Security-Policy"

  // Redirects de autenticación (misma lógica de siempre).
  if (!isAuthenticated && pathname.startsWith("/portales")) {
    const res = NextResponse.redirect(new URL("/", req.url))
    res.headers.set(cspHeader, csp)
    return res
  }

  if (isAuthenticated && pathname === "/") {
    const res = NextResponse.redirect(new URL("/portales", req.url))
    res.headers.set(cspHeader, csp)
    return res
  }

  // Continuar: propagamos el nonce a Next vía request header (para que lo
  // inyecte en sus <script>) y publicamos la política en la respuesta.
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set("x-nonce", nonce)
  requestHeaders.set("Content-Security-Policy", csp)

  const res = NextResponse.next({ request: { headers: requestHeaders } })
  res.headers.set(cspHeader, csp)
  return res
})

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
}
