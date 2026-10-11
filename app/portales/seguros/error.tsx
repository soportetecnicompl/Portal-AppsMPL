'use client'

import { useEffect } from 'react'
import { ErrorDeSeccion } from '@/components/ui/error-de-seccion'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[seguros] error de renderizado', error)
  }, [error])

  return (
    <div className="p-6">
      <ErrorDeSeccion onReintentar={reset} referencia={error.digest} contacto="avisa al equipo de IT" />
    </div>
  )
}
