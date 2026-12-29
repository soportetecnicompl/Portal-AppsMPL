'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { registrarCredito } from '@/lib/rrhh/creditos-actions'
import { textoDias } from '@/lib/rrhh/creditos'
import { Button } from '@/components/ui/button'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'

export interface PersonaElegible {
  id: string
  nombre: string
  /** true: queda sumado de una vez. false: se manda como solicitud. Lo decide el servidor. */
  directo: boolean
}

/**
 * Agregar días o pedirlos: el mismo formulario. En la ficha no se elige a quién.
 * No convierte horas en días: cuántos días son lo decide quien registra.
 */
export function CreditoFormulario({ personas, hoy, personaFija = false }: {
  personas: PersonaElegible[]
  hoy: string
  /** La ficha: ya se sabe para quién es, no se elige. */
  personaFija?: boolean
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const fija = personaFija ? (personas[0]?.id ?? '') : ''
  const VACIO = { employeeId: fija, fecha: '', dias: '', horas: '', motivo: '' }
  const [d, setD] = useState(VACIO)
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const persona = personas.find(p => p.id === d.employeeId)
  const campo = (k: keyof typeof VACIO) => ({
    value: d[k],
    onChange: (e: { target: { value: string } }) => setD(x => ({ ...x, [k]: e.target.value })),
  })

  function enviar(e: { preventDefault: () => void }) {
    e.preventDefault()
    setAviso(null)
    startTransition(async () => {
      const dias = Number(d.dias)
      const r = await registrarCredito({
        employeeId: d.employeeId, fecha: d.fecha, dias,
        horas: d.horas.trim() === '' ? null : Number(d.horas), motivo: d.motivo,
      })
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({
        ok: true,
        msg: r.estado === 'aprobada'
          ? `Se sumaron ${textoDias(dias)} al saldo de ${persona?.nombre ?? 'la persona'}.`
          : 'Solicitud enviada. Los días se suman cuando Recursos Humanos la apruebe.',
      })
      setD(VACIO)
      router.refresh()
    })
  }

  return (
    <form onSubmit={enviar} className="p-4 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {fija === '' && (
          <label className="text-xs text-ink-60 sm:col-span-2 lg:col-span-1">
            Persona
            <select required className={`${INP} mt-1`} {...campo('employeeId')}>
              <option value="">Elegí a la persona</option>
              {personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
        )}
        <label className="text-xs text-ink-60">
          Fecha trabajada
          <input required type="date" max={hoy} className={`${INP} mt-1`} {...campo('fecha')} />
        </label>
        <label className="text-xs text-ink-60">
          Días a sumar
          <input required type="number" min={0.5} max={30} step={0.5} placeholder="1" className={`${INP} mt-1 tabular-nums`} {...campo('dias')} />
        </label>
        <label className="text-xs text-ink-60">
          Horas trabajadas (opcional)
          <input type="number" min={0.25} max={744} step={0.25} className={`${INP} mt-1 tabular-nums`} {...campo('horas')} />
        </label>
      </div>
      <label className="block text-xs text-ink-60">
        Motivo (lo ve la persona en su saldo)
        <input required type="text" maxLength={500} placeholder="Inventario del sábado" className={`${INP} mt-1`} {...campo('motivo')} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" tamano="tactil" cargando={isPending}>
          {(persona ? persona.directo : personas.some(p => p.directo)) ? 'Agregar días' : 'Enviar solicitud'}
        </Button>
        {persona && !persona.directo && (
          <span className="text-xs text-ink-60">Los aprueba la administración de Recursos Humanos.</span>
        )}
      </div>
      {aviso && (
        <p role={aviso.ok ? 'status' : 'alert'} className={`text-sm ${aviso.ok ? 'text-success-150' : 'text-error-150'}`}>{aviso.msg}</p>
      )}
    </form>
  )
}
