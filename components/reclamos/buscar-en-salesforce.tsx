'use client'

import { useState, useTransition } from 'react'
import { Search, XCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { reclamosDeSalesforceAction } from '@/lib/reclamos/actions'
import type { Poliza } from '@/lib/reclamos/polizas'

const INP = 'border border-brand-10 rounded-sm px-3 py-2 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0'

function formatIdentidad(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 13)
  return [d.slice(0, 4), d.slice(4, 8), d.slice(8, 13)].filter(Boolean).join('-')
}

/**
 * Consulta los reclamos que ya existen en Salesforce para un cliente. Son de
 * solo lectura: no se editan desde el portal, viven en Salesforce.
 */
export function BuscarEnSalesforce() {
  const [abierto, setAbierto] = useState(false)
  const [identidad, setIdentidad] = useState('')
  const [polizas, setPolizas] = useState<Poliza[] | null>(null)
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()

  function buscar() {
    setError('')
    startTransition(async () => {
      const res = await reclamosDeSalesforceAction(identidad)
      if (!res.ok) { setError(res.error); setPolizas(null); return }
      setPolizas(res.polizas)
    })
  }

  const total = (polizas ?? []).reduce((n, p) => n + (p.reclamos?.length ?? 0), 0)

  return (
    <div className="bg-ink-0 border border-brand-10 rounded-md mb-4">
      <button
        onClick={() => setAbierto(v => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-brand-100">
          <Search className="w-4 h-4 text-brand" strokeWidth={2} aria-hidden />
          Buscar reclamos en Salesforce
        </span>
        {abierto
          ? <ChevronUp className="w-4 h-4 text-ink-40" strokeWidth={2} aria-hidden />
          : <ChevronDown className="w-4 h-4 text-ink-40" strokeWidth={2} aria-hidden />}
      </button>

      {abierto && (
        <div className="px-3 pb-3 border-t border-brand-10 pt-3 space-y-3">
          <div className="flex gap-2">
            <input
              className={`${INP} w-56`}
              placeholder="Ej. 0801-1990-12345"
              inputMode="numeric"
              value={identidad}
              onChange={e => setIdentidad(formatIdentidad(e.target.value))}
              onKeyDown={e => { if (e.key === 'Enter') buscar() }}
            />
            <button
              onClick={buscar}
              disabled={isPending}
              className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 rounded-sm disabled:opacity-50 transition-colors"
            >
              {isPending ? 'Buscando...' : 'Buscar'}
            </button>
          </div>

          {error && (
            <p className="inline-flex items-center gap-1.5 text-xs text-error-150 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2">
              <XCircle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden /> {error}
            </p>
          )}

          {polizas && total === 0 && (
            <p className="text-xs text-ink-60">Ese cliente no tiene reclamos registrados en Salesforce.</p>
          )}

          {polizas && total > 0 && (
            <div className="space-y-3">
              <p className="text-xs text-ink-60">{total} reclamo(s) en Salesforce. Son de solo lectura: se administran en Salesforce.</p>
              {polizas.filter(p => (p.reclamos ?? []).length > 0).map(p => (
                <div key={p.detalle_id} className="border border-brand-10 rounded-sm overflow-hidden">
                  <p className="text-[11px] font-semibold text-brand-100 bg-page px-3 py-1.5">
                    {p.numero_poliza} · {p.aseguradora} · {p.nombre_titular}
                  </p>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-wide text-ink-60 border-b border-brand-10">
                        <th className="px-3 py-1.5 font-semibold">Número</th>
                        <th className="px-3 py-1.5 font-semibold">Estado</th>
                        <th className="px-3 py-1.5 font-semibold">Diagnóstico</th>
                        <th className="px-3 py-1.5 font-semibold">Reclamado</th>
                        <th className="px-3 py-1.5 font-semibold">Pagado</th>
                        <th className="px-3 py-1.5 font-semibold">Fecha</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(p.reclamos ?? []).map(r => (
                        <tr key={r.numero} className="border-b border-brand-10/50 last:border-0">
                          <td className="px-3 py-1.5 font-mono font-semibold text-brand-100">{r.numero}</td>
                          <td className="px-3 py-1.5 text-ink-60">{r.estado}</td>
                          <td className="px-3 py-1.5 text-ink-60">{r.diagnostico || '—'}</td>
                          <td className="px-3 py-1.5 text-ink-60">L. {r.valor_reclamado.toLocaleString('es-HN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-3 py-1.5 text-ink-60">L. {r.importe_pago.toLocaleString('es-HN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-3 py-1.5 text-ink-40">{r.fecha ? r.fecha.slice(0, 10) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
