'use client'

import { useEffect } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[it-manager] error de renderizado', error)
  }, [error])

  return (
    <div className="p-6">
      <div className="max-w-md mx-auto mt-16 text-center bg-ink-0 border border-brand-10 rounded-md shadow-2 px-6 py-10">
        <AlertTriangle className="w-10 h-10 mx-auto mb-4 text-warning-150" strokeWidth={1.75} aria-hidden />
        <h1 className="text-lg font-bold text-brand-100 mb-2">No se pudo cargar esta sección</h1>
        <p className="text-sm text-ink-60 mb-6">
          Hubo un problema al consultar la información. Vuelve a intentarlo; si
          sigue igual, avisa al equipo de IT.
        </p>
        <button
          onClick={reset}
          className="inline-flex items-center gap-1.5 bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2.5 rounded-sm transition-colors"
        >
          <RotateCcw className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
          Reintentar
        </button>
        {error.digest && (
          <p className="mt-4 text-[10px] text-ink-40 font-mono">Referencia: {error.digest}</p>
        )}
      </div>
    </div>
  )
}
