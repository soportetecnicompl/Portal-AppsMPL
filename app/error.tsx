'use client'

import { useEffect } from 'react'
import { ErrorDeSeccion } from '@/components/ui/error-de-seccion'

/** Red de seguridad de toda la app: cubre cualquier ruta que no tenga su propio `error.tsx`. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[portal] error de renderizado', error)
  }, [error])

  return (
    <div className="p-6">
      <ErrorDeSeccion onReintentar={reset} referencia={error.digest} />
    </div>
  )
}
