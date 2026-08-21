import { auth } from "@/auth"
import { NextResponse } from "next/server"

// Renombrado de `middleware` a `proxy` (convención de Next 16). El runtime de
// `proxy` es siempre nodejs; no usamos edge y next-auth v5 con sesión JWT
// funciona en nodejs, así que la puerta de autenticación se mantiene igual.
export default auth(function proxy(req) {
  const isAuthenticated = !!req.auth
  const { pathname } = req.nextUrl

  if (!isAuthenticated && pathname.startsWith("/portales")) {
    return NextResponse.redirect(new URL("/", req.url))
  }

  if (isAuthenticated && pathname === "/") {
    return NextResponse.redirect(new URL("/portales", req.url))
  }
})

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
}
