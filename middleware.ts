import { auth } from "@/auth"
import { NextResponse } from "next/server"

export default auth((req) => {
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
