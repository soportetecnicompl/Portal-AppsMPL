'use client'
import { useMemo, useState } from 'react'
import { Send, TriangleAlert, X } from 'lucide-react'
import { aplicarPlantilla } from '@/lib/plantillas/aplicar-actions'
// Solo tipos: aplicar-server.ts es 'server-only' y estos imports se borran al compilar.
import type { EstadoAplicado, OrigenAplicar, PersonaAplicable, ResultadoPersona } from '@/lib/plantillas/aplicar-server'
import { MAX_PERSONAS_POR_PEDIDO } from '@/lib/plantillas/texto'
import { Button } from '@/components/ui/button'

const ERROR_GENERICO = 'No se pudo completar la acción. Revisa tu conexión e inténtalo de nuevo.'

const TEXTO_ESTADO: Record<EstadoAplicado, string> = {
  solicitado: 'Firma solicitada: se envió el correo.',
  ya_existia: 'Ya había una solicitud pendiente de este documento: no se creó otra.',
  sin_correo: 'No tiene un correo personal válido: no se pidió.',
  no_enviado: 'La solicitud se creó pero el correo no salió: reenvíala desde Firmas.',
  fuera_de_alcance: 'Está fuera de tu alcance o de tu empresa: no se pidió.',
  error: 'No se pudo pedir la firma. Vuelve a intentarlo.',
}

const CLASE_ESTADO: Record<EstadoAplicado, string> = {
  solicitado: 'text-success-200',
  ya_existia: 'text-ink-60',
  sin_correo: 'text-ink-60',
  no_enviado: 'text-error-150',
  fuera_de_alcance: 'text-ink-60',
  error: 'text-error-150',
}

/**
 * Pide la firma de una plantilla a las personas elegidas.
 *
 * Presentación solamente: el permiso, el ámbito, el alcance y el tope los vuelve a comprobar el
 * servidor. La acción puede lanzar, así que va en try/catch y todo error sale en un `role="alert"`.
 */
export function AplicarPlantilla({
  origen, nombre, personas, onCerrar,
}: {
  origen: OrigenAplicar
  nombre: string
  personas: PersonaAplicable[]
  onCerrar: () => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const [elegidas, setElegidas] = useState<Set<string>>(new Set())
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultados, setResultados] = useState<ResultadoPersona[] | null>(null)

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return q ? personas.filter(p => p.nombre.toLowerCase().includes(q)) : personas
  }, [personas, busqueda])

  const demasiadas = elegidas.size > MAX_PERSONAS_POR_PEDIDO
  const puedePedir = elegidas.size > 0 && !demasiadas && !enviando

  function alternar(id: string) {
    setElegidas(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }

  function seleccionarVisibles() {
    setElegidas(prev => {
      const n = new Set(prev)
      for (const p of visibles) if (p.tieneCorreoPersonal) n.add(p.id)
      return n
    })
  }

  async function pedir() {
    if (!puedePedir) return
    setEnviando(true)
    setError(null)
    setResultados(null)
    try {
      const r = await aplicarPlantilla(origen, personas.filter(p => elegidas.has(p.id)).map(p => p.id))
      if (!r.ok) { setError(r.error); return }
      setResultados(r.resultados)
    } catch {
      setError(ERROR_GENERICO)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <section aria-label={`Pedir firma de ${nombre}`} className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-brand-100">Pedir firma: {nombre}</h2>
          <p className="text-xs text-ink-60 mt-1 max-w-2xl">
            Cada persona recibe en su correo personal un PDF con el documento. Si ya tiene una solicitud
            pendiente de este documento, no se crea otra.
          </p>
        </div>
        <Button variante="terciario" tamano="tactil" onClick={onCerrar} aria-label="Cerrar panel" disabled={enviando}
          icono={<X className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />} />
      </header>

      <label className="block text-xs font-semibold text-ink-60">
        Buscar por nombre
        <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} disabled={enviando}
          className="mt-1 w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 font-normal outline-none focus:border-brand min-h-11 md:min-h-0" />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <Button variante="terciario" tamano="tactil" onClick={seleccionarVisibles} disabled={enviando}>
          Seleccionar todas
        </Button>
        <Button variante="terciario" tamano="tactil" onClick={() => setElegidas(new Set())}
          disabled={enviando || elegidas.size === 0}>
          Quitar selección
        </Button>
        <span className="text-xs text-ink-60" aria-live="polite">{elegidas.size} seleccionadas</span>
      </div>

      {personas.length === 0 ? (
        <p className="text-sm text-ink-60">No hay personas activas a las que puedas pedir una firma.</p>
      ) : visibles.length === 0 ? (
        <p className="text-sm text-ink-60">Ninguna persona coincide con la búsqueda.</p>
      ) : (
        <ul className="max-h-80 overflow-y-auto divide-y divide-brand-10 border border-brand-10 rounded-sm">
          {visibles.map(p => (
            <li key={p.id}>
              <label className={`flex items-center gap-3 px-3 min-h-11 text-sm ${
                p.tieneCorreoPersonal ? 'cursor-pointer hover:bg-brand-10/50 text-ink-100' : 'text-ink-60'}`}>
                <input type="checkbox" checked={elegidas.has(p.id)} disabled={!p.tieneCorreoPersonal || enviando}
                  onChange={() => alternar(p.id)} className="w-4 h-4 shrink-0" />
                <span>{p.nombre}</span>
                {!p.tieneCorreoPersonal && <span className="text-xs">sin correo personal</span>}
              </label>
            </li>
          ))}
        </ul>
      )}

      {demasiadas && (
        <p className="text-xs text-error-150">
          Hay {elegidas.size} personas elegidas: el máximo de {MAX_PERSONAS_POR_PEDIDO} a la vez. Quita algunas.
        </p>
      )}

      {error && (
        <p className="flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border bg-error-10 text-error-150 border-error-150/25" role="alert">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <span className="leading-relaxed">{error}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button tamano="tactil" onClick={pedir} disabled={!puedePedir} cargando={enviando}
          icono={<Send className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
          Pedir firma
        </Button>
        <Button variante="terciario" tamano="tactil" onClick={onCerrar} disabled={enviando}>Cerrar</Button>
      </div>

      {resultados && (
        <div role="status" className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-brand-60">Resultado</h3>
          {resultados.length === 0 ? (
            <p className="text-sm text-ink-60">No hubo resultados.</p>
          ) : (
            <ul className="divide-y divide-brand-10 border border-brand-10 rounded-sm">
              {resultados.map(r => (
                <li key={r.employeeId} className="px-3 py-2 text-sm">
                  <span className="font-medium text-ink-100">{r.nombre}</span>
                  {' '}
                  <span className={CLASE_ESTADO[r.estado]}>{TEXTO_ESTADO[r.estado]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
