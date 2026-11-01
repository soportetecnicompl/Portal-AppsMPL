import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Lo que se ve cuando una pantalla falla al renderizar. Es el contenido de
 * `app/portales/it-manager/error.tsx` hecho compartido: cada `error.tsx` es un envoltorio fino que
 * registra el error y pinta esto.
 */
export function ErrorDeSeccion({
  onReintentar, contacto = 'avisa al equipo de IT', referencia,
}: {
  onReintentar: () => void
  contacto?: string
  referencia?: string
}) {
  return (
    <div className="max-w-md mx-auto mt-16 text-center bg-ink-0 border border-brand-10 rounded-md shadow-2 px-6 py-10" role="alert">
      <AlertTriangle className="w-10 h-10 mx-auto mb-4 text-warning-150" strokeWidth={1.75} aria-hidden />
      <h1 className="text-lg font-bold text-brand-100 mb-2">No se pudo cargar esta sección</h1>
      <p className="text-sm text-ink-60 mb-6">
        Hubo un problema al consultar la información. Vuelve a intentarlo; si sigue igual, {contacto}.
      </p>
      <Button onClick={onReintentar} icono={<RotateCcw className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}>
        Reintentar
      </Button>
      {referencia && <p className="mt-4 text-[10px] text-ink-40 font-mono">Referencia: {referencia}</p>}
    </div>
  )
}
