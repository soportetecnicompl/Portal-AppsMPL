import type { Metadata } from "next"
import { DM_Sans } from "next/font/google"
import "./globals.css"

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-dm-sans",
  display: "swap",
})

export const metadata: Metadata = {
  title: "Portal MPL",
  description: "Portal interno de aplicaciones MPL",
}

// La CSP por nonce (ver proxy.ts) requiere render dinámico: Next solo inyecta el
// nonce del momento en los <script> de páginas renderizadas por petición. Sin
// esto, las rutas estáticas (/portales/soporte, /_not-found) servían scripts sin
// nonce y violaban la política. El resto de rutas ya eran dinámicas.
export const dynamic = "force-dynamic"

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es" className={dmSans.variable}>
      <body className="antialiased">{children}</body>
    </html>
  )
}
