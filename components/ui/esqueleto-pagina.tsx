/**
 * El esqueleto de carga. Tres formas, para que lo que se ve mientras carga se parezca a lo que va a
 * aparecer: una lista (la mayoría de las pantallas), un tablero de tarjetas y una ficha de bloques.
 * Sigue la convención de `app/portales/it-manager/loading.tsx`: región `aria-busy`, `aria-live` y un
 * texto solo para lectores de pantalla.
 */
export type VarianteEsqueleto = 'lista' | 'tablero' | 'ficha'

const PULSO = 'rounded-sm bg-ink-10 animate-pulse'

function Cabecera() {
  return (
    <div className="mb-6 space-y-2">
      <div className={`h-6 w-52 ${PULSO}`} />
      <div className={`h-4 w-72 ${PULSO}`} />
    </div>
  )
}

export function EsqueletoPagina({ variante = 'lista' }: { variante?: VarianteEsqueleto }) {
  return (
    <div className="p-6" aria-busy="true" aria-live="polite">
      <Cabecera />
      {variante === 'lista' && (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} data-fila className="h-16 rounded-md border border-brand-10 bg-ink-0 animate-pulse" />
          ))}
        </div>
      )}
      {variante === 'tablero' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} data-tarjeta className="rounded-md border border-brand-10 bg-ink-0 p-4">
              <div className={`h-3 w-24 mb-3 ${PULSO}`} />
              <div className={`h-8 w-16 mb-2 ${PULSO}`} />
              <div className={`h-3 w-32 ${PULSO}`} />
            </div>
          ))}
        </div>
      )}
      {variante === 'ficha' && (
        <div className="space-y-4">
          {[0, 1, 2].map(i => (
            <div key={i} data-bloque className="rounded-md border border-brand-10 bg-ink-0 p-4 space-y-2">
              <div className={`h-4 w-40 ${PULSO}`} />
              <div className={`h-3 w-full ${PULSO}`} />
              <div className={`h-3 w-5/6 ${PULSO}`} />
            </div>
          ))}
        </div>
      )}
      <span className="sr-only">Cargando información del portal…</span>
    </div>
  )
}
