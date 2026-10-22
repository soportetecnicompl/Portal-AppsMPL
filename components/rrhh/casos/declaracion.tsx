'use client'
import { useRef, useState, useTransition } from 'react'
import { declararEnCaso } from '@/lib/rrhh/casos/atencion-actions'
import { Button } from '@/components/ui/button'

const FALLO = 'No se pudo completar la acción en el caso, inténtalo de nuevo'
const BOTON = 'min-h-11 md:min-h-0 w-full sm:w-auto'

/**
 * La declaración que pide la primera apertura de un caso (Ruling 8), antes de ver nada de su contenido.
 * "No" deja la fila `no_involucrado` y sigue; "Sí" excusa a la persona de ese caso para siempre (deja de
 * verlo). Llama a la acción y, si sale bien, avisa con `alDeclarar(involucrado)`; el error, tal cual.
 * Con `alCancelar`, un tercer botón vuelve atrás sin declarar nada.
 */
export function Declaracion({ casoId, alDeclarar, alCancelar }: {
  casoId: string
  alDeclarar: (involucrado: boolean) => void
  alCancelar?: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const enviando = useRef(false)

  function declarar(involucrado: boolean) {
    if (enviando.current) return
    enviando.current = true
    setError(null)
    startTransition(async () => {
      try {
        const r = await declararEnCaso(casoId, involucrado)
        if (!r.ok) {
          setError(r.error)
          return
        }
        alDeclarar(involucrado)
      } catch {
        setError(FALLO)
      } finally {
        enviando.current = false
      }
    })
  }

  return (
    <div className="space-y-3 rounded-md border border-brand-20 bg-page px-4 py-3">
      <p className="text-sm text-ink-100">
        Antes de ver el caso: ¿estás involucrado/a en él, o alguien involucrado está a tu cargo?
      </p>
      <p className="text-xs text-ink-60">
        Si lo estás, te apartas de este caso y deja de aparecerte. No se puede deshacer.
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <Button onClick={() => declarar(false)} disabled={isPending} className={BOTON}>
          No estoy involucrado/a
        </Button>
        <Button variante="secundario" onClick={() => declarar(true)} disabled={isPending} className={BOTON}>
          Sí, estoy involucrado/a
        </Button>
        {alCancelar && (
          <Button variante="terciario" onClick={alCancelar} disabled={isPending} className={BOTON}>
            Cancelar
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
    </div>
  )
}
