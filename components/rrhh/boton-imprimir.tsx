'use client'
import { Printer } from 'lucide-react'

/**
 * El botón de imprimir. Es un componente aparte por una sola razón: `window.print()` necesita el
 * navegador, y sin este archivo la página del contrato tendría que ser un componente de cliente
 * entero — con el texto del contrato viajando como props en vez de renderizarse en el servidor.
 */
export function BotonImprimir() {
  return (
    <button type="button" onClick={() => window.print()}
            className="px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold inline-flex items-center gap-1.5">
      <Printer className="w-4 h-4" strokeWidth={2} aria-hidden /> Imprimir o guardar PDF
    </button>
  )
}
