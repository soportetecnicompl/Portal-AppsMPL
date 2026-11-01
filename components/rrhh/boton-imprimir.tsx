'use client'
import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * El botón de imprimir. Es un componente aparte por una sola razón: `window.print()` necesita el
 * navegador, y sin este archivo la página del contrato tendría que ser un componente de cliente
 * entero — con el texto del contrato viajando como props en vez de renderizarse en el servidor.
 */
export function BotonImprimir() {
  return (
    <Button onClick={() => window.print()}>
      <Printer className="w-4 h-4" strokeWidth={2} aria-hidden /> Imprimir o guardar PDF
    </Button>
  )
}
