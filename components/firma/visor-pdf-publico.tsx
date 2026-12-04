'use client'
import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'

/**
 * El PDF de la página pública de firma. Mismo enfoque que `VisorDocumento` del expediente: la CSP
 * solo deja iframes de `'self'` y `blob:`, así que el PDF se baja con `fetch` (la URL firmada es de
 * Supabase, permitido en `connect-src`) y se muestra desde un `blob:` que se libera al salir.
 */
export function VisorPdfPublico({ url, titulo }: { url: string; titulo: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelado = false
    let creado: string | null = null
    async function cargar() {
      try {
        const r = await fetch(url)
        if (!r.ok) throw new Error(String(r.status))
        const blob = await r.blob()
        if (cancelado) return
        creado = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
        setBlobUrl(creado)
      } catch {
        if (!cancelado) setError(true)
      }
    }
    void cargar()
    return () => {
      cancelado = true
      if (creado) URL.revokeObjectURL(creado)
    }
  }, [url])

  if (error) {
    return <p role="alert" className="text-sm text-error-100 p-4">No se pudo mostrar el documento. Recarga la página.</p>
  }
  if (!blobUrl) {
    return (
      <div className="flex items-center justify-center gap-2 h-full text-sm text-brand-60" role="status">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Cargando documento…
      </div>
    )
  }
  return <iframe src={blobUrl} title={titulo} className="w-full h-full border-0" />
}
