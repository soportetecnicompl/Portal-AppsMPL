'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ESTADO_CREDITO_META, textoDias, type Credito } from '@/lib/rrhh/creditos'
import { anularCredito, aprobarCredito, rechazarCredito } from '@/lib/rrhh/creditos-actions'
import { Button } from '@/components/ui/button'

export interface CreditoEnPantalla extends Credito {
  /** Vacío donde ya se sabe de quién es (la ficha, el autoservicio). */
  persona?: string
  /** Lo decide el servidor con las mismas reglas que las acciones. */
  puedeResolver: boolean
}

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

/** Los días por compensación con su estado, y las acciones de quien los resuelve. */
export function CreditosLista({ creditos, vacio, etiqueta }: {
  creditos: CreditoEnPantalla[]
  vacio: string
  etiqueta: string
}) {
  if (creditos.length === 0) return <p className="px-4 py-6 text-sm text-ink-60">{vacio}</p>
  return (
    <ul className="divide-y divide-brand-10" aria-label={etiqueta}>
      {creditos.map(c => <Renglon key={c.id} c={c} />)}
    </ul>
  )
}

function Renglon({ c }: { c: CreditoEnPantalla }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [modo, setModo] = useState<'aprobar' | 'rechazar' | 'anular' | null>(null)
  const [dias, setDias] = useState(String(c.dias))
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const meta = ESTADO_CREDITO_META[c.estado]
  const deQuien = c.persona ? ` de ${c.persona}` : ''

  function abrir(m: typeof modo) { setError(''); setMotivo(''); setDias(String(c.dias)); setModo(m) }

  function confirmar() {
    setError('')
    startTransition(async () => {
      const r = modo === 'aprobar' ? await aprobarCredito(c.id, Number(dias))
        : modo === 'rechazar' ? await rechazarCredito(c.id, motivo)
        : await anularCredito(c.id, motivo)
      if (!r.ok) { setError(r.error); return }
      setModo(null)
      router.refresh()
    })
  }

  return (
    <li className="px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-sm text-ink-100 break-words">
            {c.persona && <><strong className="font-medium">{c.persona}</strong> · </>}
            <span className="tabular-nums">{textoDias(c.dias)}</span>
            {c.estado === 'aprobada' && c.dias !== c.dias_solicitados && (
              <span className="text-ink-60"> (se pidieron {c.dias_solicitados})</span>
            )}
            <span className="text-ink-60 tabular-nums"> · por el {c.fecha}{c.horas !== null && ` · ${c.horas} h`}</span>
          </p>
          <p className="text-xs text-ink-60 mt-0.5 break-words">{c.motivo}</p>
          <p className="text-xs text-ink-40 mt-0.5 break-words">
            {c.estado === 'aprobada' && c.resuelto_por_email === c.solicitado_por_email
              ? `Lo agregó ${c.resuelto_por_email}`
              : `Lo pidió ${c.solicitado_por_email}${c.estado === 'aprobada' ? ` · lo aprobó ${c.resuelto_por_email}` : ''}`}
          </p>
          {c.estado === 'rechazada' && <p className="text-xs text-error-150 mt-0.5 break-words">{c.resuelto_por_email}: {c.resolucion}</p>}
          {c.estado === 'anulada' && <p className="text-xs text-error-150 mt-0.5 break-words">Lo anuló {c.anulado_por_email}: {c.motivo_anulacion}</p>}
        </div>
        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${meta.clase}`}>{meta.label}</span>
        {c.puedeResolver && modo === null && c.estado === 'pendiente' && (
          <span className="flex gap-3">
            <Button tamano="tactil" onClick={() => abrir('aprobar')} aria-label={`Aprobar los días${deQuien}`}>Aprobar</Button>
            <Button tamano="tactil" variante="secundario" onClick={() => abrir('rechazar')} aria-label={`Rechazar los días${deQuien}`}>Rechazar</Button>
          </span>
        )}
        {c.puedeResolver && modo === null && c.estado === 'aprobada' && (
          <Button tamano="tactil" variante="secundario" onClick={() => abrir('anular')} aria-label={`Anular los días${deQuien}`}>Anular</Button>
        )}
      </div>

      {modo !== null && (
        <div className="flex flex-wrap items-end gap-3 bg-brand-10/40 rounded-sm p-3">
          {modo === 'aprobar' ? (
            <label className="text-xs text-ink-60">
              Días que se suman
              <input type="number" min={0.5} max={30} step={0.5} value={dias} onChange={e => setDias(e.target.value)}
                     className={`${INP} block mt-1 w-28 tabular-nums`} />
            </label>
          ) : (
            <label className="text-xs text-ink-60 flex-1 min-w-52">
              {modo === 'rechazar' ? 'Por qué se rechaza' : 'Por qué se anula'}
              <input type="text" maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)}
                     className={`${INP} block mt-1 w-full`} />
            </label>
          )}
          <Button tamano="tactil" variante={modo === 'aprobar' ? 'primario' : 'destructivo'} cargando={isPending} onClick={confirmar}>
            {modo === 'aprobar' ? 'Confirmar aprobación' : modo === 'rechazar' ? 'Confirmar rechazo' : 'Confirmar anulación'}
          </Button>
          <Button tamano="tactil" variante="secundario" disabled={isPending} onClick={() => setModo(null)}>Volver</Button>
          {error && <p role="alert" className="basis-full text-sm text-error-150">{error}</p>}
        </div>
      )}
    </li>
  )
}
