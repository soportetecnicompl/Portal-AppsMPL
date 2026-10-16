import type { Metadata, Viewport } from "next"
import { Poppins } from "next/font/google"
import "./globals.css"

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
})

export const metadata: Metadata = {
  title: "Portal MPL",
  description: "Portal interno de aplicaciones MPL",
}

// El color de la barra del navegador en el celular: el --blue-100 de globals.css.
export const viewport: Viewport = { themeColor: '#2b2e70' }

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
    <html lang="es" className={poppins.variable}>
      <body className="antialiased">{children}</body>
    </html>
  )
}
