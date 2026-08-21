'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'

/**
 * Copia `texto` al portapapeles con confirmación visual. Se usa para llevar
 * los datos del reclamo a los portales de las aseguradoras.
 */
export function BotonCopiar({ texto, etiqueta = 'Copiar datos' }: { texto: string; etiqueta?: string }) {
  const [copiado, setCopiado] = useState(false)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      // Sin permiso de portapapeles (http o navegador viejo): no hay nada que hacer
    }
  }

  return (
    <button
      onClick={copiar}
      type="button"
      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-sm border border-brand-10 text-brand-100 bg-ink-0 hover:bg-brand-10/40 transition-colors"
    >
      {copiado
        ? <Check className="w-3.5 h-3.5 text-success-150" strokeWidth={2} aria-hidden />
        : <Copy className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}
      {copiado ? 'Copiado' : etiqueta}
    </button>
  )
}
