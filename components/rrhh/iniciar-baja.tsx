'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { UserMinus } from 'lucide-react'
import { iniciarProceso } from '@/lib/rrhh/procesos-actions'
import { Button } from '@/components/ui/button'

/**
 * «Iniciar una baja» desde Ingresos y salidas: se elige a la persona y la fecha de salida REAL, y
 * se abre el proceso. Antes solo se podía desde la ficha, que obligaba a saber dónde estaba.
 *
 * Es la misma acción que usa la ficha (`iniciarProceso`): el servidor vuelve a comprobar el alcance y
 * que no haya ya una baja abierta, así que la lista de acá es una comodidad, no una barrera.
 */
export function IniciarBaja({
  personas, hoy,
}: {
  /** Las personas ACTIVAS que todavía no tienen una baja en curso. */
  personas: { id: string; nombre: string }[]
  /** Fecha de referencia del servidor. */
  hoy: string
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [abierto, setAbierto] = useState(false)
  const [persona, setPersona] = useState('')
  const [fecha, setFecha] = useState(hoy)
  const [error, setError] = useState('')

  function iniciar() {
    setError('')
    startTransition(async () => {
      const r = await iniciarProceso(persona, 'offboarding', fecha)
      if (!r.ok) { setError(r.error); return }
      router.push(`/portales/rrhh/procesos/${r.id}`)
    })
  }

  if (!abierto) {
    return (
      <Button variante="secundario" onClick={() => setAbierto(true)}>
        <UserMinus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Iniciar una baja
      </Button>
    )
  }

  return (
    <section aria-label="Iniciar una baja"
             className="basis-full flex flex-wrap items-end gap-2 bg-ink-0 border border-brand-10 rounded-md px-3 py-3">
      <label className="text-xs text-ink-60 basis-full sm:basis-auto sm:min-w-64">
        <span className="block mb-1 font-medium">Persona</span>
        <select value={persona} onChange={e => setPersona(e.target.value)}
                className="w-full min-h-11 px-3 py-2 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand">
          <option value="">Elegí a la persona…</option>
          {personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
      </label>
      <label className="text-xs text-ink-60">
        <span className="block mb-1 font-medium">Fecha de salida</span>
        <input type="date" value={fecha} onChange={e => setFecha(e.target.value)}
               className="min-h-11 px-3 py-2 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand" />
      </label>
      <Button className="min-h-11" disabled={isPending || !persona || !fecha} onClick={iniciar}>
        {isPending ? 'Iniciando…' : 'Iniciar la baja'}
      </Button>
      <button onClick={() => { setAbierto(false); setError('') }}
              className="min-h-11 px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
        Cancelar
      </button>
      {error && <p role="alert" className="basis-full text-sm text-error-150">{error}</p>}
      <p className="basis-full text-xs text-ink-40 leading-relaxed">
        La persona queda activa hasta que la baja se cierre, y no se puede cerrar mientras haya equipo sin
        devolver o licencias sin revocar. La fecha es la de salida real, no la de hoy.
      </p>
    </section>
  )
}
