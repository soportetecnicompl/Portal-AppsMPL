import type { Metadata } from 'next'
import { obtenerSolicitudPublica } from '@/lib/firma/firmar'
import { VentanaFirma } from '@/components/firma/ventana-firma'
import { VisorPdfPublico } from '@/components/firma/visor-pdf-publico'
import { IsotipoMpl } from '@/components/logo-mpl'

// Página PÚBLICA (sin sesión), accesible solo con el enlace del correo. El token va en la URL:
//  · `noindex`: que ningún buscador la guarde;
//  · `referrer: no-referrer`: al abrir cualquier enlace desde aquí el token no viaja en `Referer`.
export const metadata: Metadata = {
  title: 'Firma de documento',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

// Depende de la petición (IP para el límite de intentos): nunca se cachea ni se prerrenderiza.
export const dynamic = 'force-dynamic'

export default async function PaginaFirma({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  // El límite de intentos por IP y la validación del enlace ocurren dentro de la acción.
  const solicitud = await obtenerSolicitudPublica(token)

  if (!solicitud.ok) {
    // Un solo mensaje para todo motivo (inexistente, vencido, usado, anulado, límite): no se
    // confirma nada sobre el enlace.
    return (
      <main className="min-h-screen bg-page flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-2">
          <h1 className="text-lg font-semibold">Este enlace no es válido o ya fue usado</h1>
          <p className="text-sm text-brand-60">Si necesitas firmar un documento, pide a RRHH que te envíe un enlace nuevo.</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-page p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex items-center gap-3">
          <IsotipoMpl className="w-9 h-9 text-brand shrink-0" />
          <div>
            <h1 className="text-xl font-semibold text-brand-100">{solicitud.nombre}</h1>
            <p className="text-sm text-brand-60">Lee el documento y firma al final.</p>
          </div>
        </header>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="h-[60vh] lg:h-[80vh] rounded-md border border-brand-10 overflow-hidden bg-ink-0">
            <VisorPdfPublico url={solicitud.pdfUrl} titulo={solicitud.nombre} />
          </div>
          <section aria-label="Firma" className="rounded-md border border-brand-10 p-4 bg-ink-0 h-fit">
            <VentanaFirma token={token} nombreDocumento={solicitud.nombre} />
          </section>
        </div>
      </div>
    </main>
  )
}
