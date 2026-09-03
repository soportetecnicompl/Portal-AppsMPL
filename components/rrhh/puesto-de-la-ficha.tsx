'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Briefcase, Check, Pencil, X } from 'lucide-react'
import { asignarPuesto } from '@/lib/rrhh/actions'

/**
 * El puesto del colaborador, editable desde su ficha.
 *
 * ── Por qué acá y no en Catálogos ──
 * Catálogos administra la LISTA de puestos —crearlos, renombrarlos, desactivarlos—; quién ocupa
 * cuál es un dato de la persona. Ponerlo en catálogos habría obligado a buscar a alguien dentro de
 * una lista de puestos para cambiarle el suyo, que es al revés de como se piensa el cambio: se
 * abre a la persona y se le cambia el puesto.
 *
 * Hasta ahora `puesto_id` sólo se podía poner al dar de alta, así que quien ascendía se quedaba
 * con el puesto del día que entró.
 *
 * El cambio queda en la bitácora del expediente como un movimiento 'cambio_puesto': lo escribe la
 * acción, no esta pantalla.
 */
interface PuestoOpcion { id: string; nombre: string }

export function PuestoDeLaFicha({
  employeeId, puestoId, puestos, puedeEditar,
}: {
  employeeId: string
  puestoId: string | null
  puestos: PuestoOpcion[]
  puedeEditar: boolean
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [editando, setEditando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [elegido, setElegido] = useState(puestoId ?? '')

  const actual = puestos.find(p => p.id === puestoId)

  function guardar() {
    setError(null)
    startTransition(async () => {
      const r = await asignarPuesto(employeeId, elegido || null)
      if ('error' in r) { setError(r.error); return }
      setEditando(false)
      router.refresh()
    })
  }

  if (!editando) {
    return (
      <span className="inline-flex items-center gap-1">
        <span className={`px-2 py-0.5 rounded-full font-medium inline-flex items-center gap-1 ${
          actual ? 'bg-brand-10 text-brand-100' : 'bg-ink-10 text-ink-40'
        }`}>
          <Briefcase className="w-3 h-3" strokeWidth={2} aria-hidden />
          {actual?.nombre ?? 'Sin puesto'}
        </span>
        {puedeEditar && (
          <button type="button" onClick={() => { setElegido(puestoId ?? ''); setEditando(true) }}
                  aria-label="Cambiar el puesto"
                  className="p-0.5 text-ink-40 hover:text-brand-100 transition-colors">
            <Pencil className="w-3 h-3" strokeWidth={2} aria-hidden />
          </button>
        )}
      </span>
    )
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <select value={elegido} onChange={e => setElegido(e.target.value)} autoFocus
              aria-label="Puesto"
              className="px-2 py-0.5 rounded-sm border border-brand-20 bg-page text-xs text-ink-100 outline-none focus:border-brand">
        <option value="">Sin puesto</option>
        {puestos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
      </select>
      <button type="button" onClick={guardar} disabled={isPending} aria-label="Guardar el puesto"
              className="p-0.5 text-success-150 hover:bg-success-10 rounded-sm disabled:opacity-50 transition-colors">
        <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden />
      </button>
      <button type="button" onClick={() => { setEditando(false); setError(null) }}
              aria-label="Cancelar"
              className="p-0.5 text-ink-40 hover:text-ink-100 transition-colors">
        <X className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden />
      </button>
      {error && <span className="text-error-150 basis-full">{error}</span>}
    </span>
  )
}
