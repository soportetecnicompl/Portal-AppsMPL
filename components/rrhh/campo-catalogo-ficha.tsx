'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Pencil, X, type LucideIcon } from 'lucide-react'

/**
 * Un campo de catálogo del colaborador —su puesto, su departamento— editable desde su ficha.
 *
 * ── Por qué acá y no en Catálogos ──
 * Catálogos administra la LISTA: crear puestos, renombrar departamentos, fusionarlos. Quién ocupa
 * cuál es un dato de la PERSONA. Ponerlo allá obligaba a buscar a alguien dentro de una lista de
 * puestos para cambiarle el suyo, que es al revés de como se piensa el cambio: se abre a la
 * persona y se le cambia el puesto.
 *
 * Hasta ahora ninguno de los dos se podía cambiar. `puesto_id` sólo se ponía al dar de alta, y el
 * departamento sólo se podía ASIGNAR desde la sección "Sin departamento" de Catálogos — que por
 * definición lista únicamente a quien no tiene ninguno, así que a quien ya tenía uno no había
 * forma de moverlo.
 *
 * ── Uno solo para los dos ──
 * Son el mismo gesto sobre dos columnas: elegir de una lista, guardar, y que quede en la bitácora.
 * Lo único que cambia es a qué acción escribe, y eso entra por `onGuardar` — que quien lo usa toma
 * de `lib/rrhh/actions`, no de un parámetro libre.
 *
 * El movimiento del expediente lo escribe la ACCIÓN, no esta pantalla: una bitácora que dependiera
 * de que la interfaz se acuerde de anotar sería una bitácora con huecos.
 */
interface Opcion { id: string; nombre: string }

export function CampoCatalogoFicha({
  valorId, opciones, Icono, etiquetaVacia, ariaLabel, puedeEditar, onGuardar,
}: {
  valorId: string | null
  opciones: Opcion[]
  Icono: LucideIcon
  /** Qué decir cuando no hay valor. "Sin puesto", "Sin departamento". */
  etiquetaVacia: string
  ariaLabel: string
  puedeEditar: boolean
  onGuardar: (id: string | null) => Promise<{ error: string } | { ok: true }>
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [editando, setEditando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [elegido, setElegido] = useState(valorId ?? '')

  /*
    El nombre sale de las OPCIONES, no de una prop aparte. Si el valor apunta a una fila que ya no
    está en la lista —un puesto desactivado, un departamento fusionado— se dice, en vez de mostrar
    la etiqueta de vacío: "sin puesto" y "puesto que ya no existe" son dos problemas distintos y
    sólo el segundo hay que arreglarlo.
  */
  const actual = opciones.find(o => o.id === valorId)
  const huerfano = valorId !== null && actual === undefined

  function guardar() {
    setError(null)
    startTransition(async () => {
      const r = await onGuardar(elegido || null)
      if ('error' in r) { setError(r.error); return }
      setEditando(false)
      router.refresh()
    })
  }

  if (!editando) {
    return (
      <span className="inline-flex items-center gap-1">
        <span className={`px-2 py-0.5 rounded-full font-medium inline-flex items-center gap-1 ${
          huerfano ? 'bg-warning-10 text-warning-150'
            : actual ? 'bg-brand-10 text-brand-100'
            : 'bg-ink-10 text-ink-40'
        }`}>
          <Icono className="w-3 h-3" strokeWidth={2} aria-hidden />
          {huerfano ? `${etiquetaVacia.replace('Sin ', '')} desactivado` : actual?.nombre ?? etiquetaVacia}
        </span>
        {puedeEditar && (
          <button type="button" onClick={() => { setElegido(valorId ?? ''); setEditando(true) }}
                  aria-label={`Cambiar ${ariaLabel}`}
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
              aria-label={ariaLabel}
              className="px-2 py-0.5 rounded-sm border border-brand-20 bg-page text-xs text-ink-100 outline-none focus:border-brand">
        <option value="">{etiquetaVacia}</option>
        {opciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}
      </select>
      <button type="button" onClick={guardar} disabled={isPending} aria-label="Guardar"
              className="p-0.5 text-success-150 hover:bg-success-10 rounded-sm disabled:opacity-50 transition-colors">
        <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden />
      </button>
      <button type="button" onClick={() => { setEditando(false); setError(null) }} aria-label="Cancelar"
              className="p-0.5 text-ink-40 hover:text-ink-100 transition-colors">
        <X className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden />
      </button>
      {error && <span className="text-error-150 basis-full leading-relaxed">{error}</span>}
    </span>
  )
}
