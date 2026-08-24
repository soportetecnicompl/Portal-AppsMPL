'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileText, X, CheckCircle2, AlertCircle, Clock } from 'lucide-react'
import { ESTADO_META } from '@/lib/reclamos/estados'
import { filtrarReclamos, agenteDe, CRITERIOS_VACIOS, SIN_ASIGNAR, LIMITE_RECLAMOS, type CriteriosFiltro, type Orden } from '@/lib/reclamos/filtros'
import { subtipoRamo, fechaTablero } from '@/lib/reclamos/presentacion'
import type { Reclamo, ReclamoTipo, EstadoReclamo } from '@/lib/reclamos/types'

const SEL = 'border border-brand-10 rounded-sm px-2.5 py-2 text-sm text-brand-100 bg-ink-0 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10'

const ESTADOS: EstadoReclamo[] = [
  'nuevo', 'documentacion_incompleta', 'en_proceso', 'enviado_aseguradora', 'aprobado', 'rechazado', 'pagado_cerrado',
]

interface Props {
  reclamos: Reclamo[]
  tipos: ReclamoTipo[]
  canCreate: boolean
}

export function TableroView({ reclamos, tipos }: Props) {
  const router = useRouter()
  const [c, setC] = useState<CriteriosFiltro>(CRITERIOS_VACIOS)

  const tipoById = Object.fromEntries(tipos.map(t => [t.id, t]))
  const filtrados = useMemo(() => filtrarReclamos(reclamos, c), [reclamos, c])

  const set = <K extends keyof CriteriosFiltro>(k: K, v: CriteriosFiltro[K]) =>
    setC(prev => ({ ...prev, [k]: v }))

  const agentes = useMemo(
    () => Array.from(new Set(reclamos.map(agenteDe).filter((a): a is string => !!a))).sort(),
    [reclamos],
  )

  const contarTipo = (id: string) => reclamos.filter(r => r.tipo_id === id).length
  const contarEstado = (e: EstadoReclamo) => reclamos.filter(r => r.estado === e).length
  const hayFiltros = JSON.stringify(c) !== JSON.stringify(CRITERIOS_VACIOS)

  return (
    <div>
      <div className="bg-ink-0 border border-brand-10 rounded-md p-3 mb-4">
        <div className="flex flex-wrap gap-2 items-end">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Tipo</span>
            <select className={SEL} value={c.tipo} onChange={e => set('tipo', e.target.value)}>
              <option value="todos">Todos ({reclamos.length})</option>
              {tipos.map(t => (
                <option key={t.id} value={t.id}>{t.nombre} ({contarTipo(t.id)})</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Estado</span>
            <select className={SEL} value={c.estado} onChange={e => set('estado', e.target.value as CriteriosFiltro['estado'])}>
              <option value="todos">Todos ({reclamos.length})</option>
              {ESTADOS.map(e => (
                <option key={e} value={e}>{ESTADO_META[e].label} ({contarEstado(e)})</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Agente</span>
            <select className={SEL} value={c.agente} onChange={e => set('agente', e.target.value)}>
              <option value="todos">Todos</option>
              <option value={SIN_ASIGNAR}>Sin asignar</option>
              {agentes.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Fecha</span>
            <select className={SEL} value={c.campoFecha} onChange={e => set('campoFecha', e.target.value as CriteriosFiltro['campoFecha'])}>
              <option value="reclamo">Del reclamo</option>
              <option value="gasto">Del gasto</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Desde</span>
            <input className={SEL} type="date" value={c.desde} onChange={e => set('desde', e.target.value)} />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Hasta</span>
            <input className={SEL} type="date" value={c.hasta} onChange={e => set('hasta', e.target.value)} />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Ordenar</span>
            <select className={SEL} value={c.orden} onChange={e => set('orden', e.target.value as Orden)}>
              <option value="reciente">Más reciente</option>
              <option value="antiguo">Más antiguo</option>
              <option value="monto">Mayor monto</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 flex-1 min-w-[12rem]">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Buscar</span>
            <input
              className={SEL}
              placeholder="Número, asegurado, identidad, póliza..."
              value={c.texto}
              onChange={e => set('texto', e.target.value)}
            />
          </label>
        </div>

        <div className="flex items-center gap-3 mt-2.5">
          <p className="text-xs text-ink-60">
            {filtrados.length} de {reclamos.length} reclamo(s)
          </p>
          {hayFiltros && (
            <button
              onClick={() => setC(CRITERIOS_VACIOS)}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:text-brand-100 transition-colors"
            >
              <X className="w-3 h-3" strokeWidth={2} aria-hidden /> Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {reclamos.length >= LIMITE_RECLAMOS && (
        <p className="text-xs text-warning-200 bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2 mb-3">
          Se muestran los {LIMITE_RECLAMOS} reclamos más recientes. Usa los filtros de fecha para ver los anteriores.
        </p>
      )}

      {/* Tabla */}
      {filtrados.length === 0 ? (
        <div className="text-center py-20 text-ink-60">
          <FileText className="w-10 h-10 mx-auto mb-3 opacity-30" strokeWidth={1.75} aria-hidden />
          <p className="text-sm">Sin reclamos {reclamos.length > 0 ? 'con estos filtros' : 'todavía'}</p>
        </div>
      ) : (
        <div className="overflow-x-auto bg-ink-0 border border-brand-10 rounded-md">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-ink-60 border-b border-brand-10">
                <th className="px-4 py-3 font-semibold">Número</th>
                <th className="px-4 py-3 font-semibold">Tipo</th>
                <th className="px-4 py-3 font-semibold">Asegurado</th>
                <th className="px-4 py-3 font-semibold">Póliza</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 font-semibold">Agente</th>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Sync</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(r => {
                const t = tipoById[r.tipo_id]
                const em = ESTADO_META[r.estado]
                return (
                  <tr
                    key={r.id}
                    onClick={() => router.push(`/portales/seguros/reclamos/${r.id}`)}
                    className="border-b border-brand-10/50 last:border-0 hover:bg-brand-10/40 cursor-pointer"
                  >
                    <td className="px-4 py-3 align-top font-mono text-xs font-semibold text-brand-100">{r.numero}</td>
                    <td className="px-4 py-3 align-top">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-brand-10 bg-brand-10 text-brand-100 whitespace-nowrap">
                        {t?.nombre ?? r.tipo_id}
                      </span>
                      {(() => {
                        const st = subtipoRamo((r.datos_tipo as { ramo?: unknown }).ramo)
                        return st && <span className="block text-[11px] text-ink-60 mt-0.5 pl-2">{st}</span>
                      })()}
                    </td>
                    <td className="px-4 py-3 align-top text-brand-100">
                      {r.afectado_nombre || r.asegurado_nombre || '—'}
                      {r.asegurado_identidad && <span className="block text-[11px] text-ink-40">{r.asegurado_identidad}</span>}
                    </td>
                    <td className="px-4 py-3 align-top text-[11px] text-ink-60">{r.poliza_numero || '—'}</td>
                    <td className="px-4 py-3 align-top">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${em.bg} ${em.color}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${em.dot}`} />{em.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink-60">{agenteDe(r) || <span className="text-ink-40">Sin asignar</span>}</td>
                    <td className="px-4 py-3 align-top text-xs text-ink-60 whitespace-nowrap">
                      {(() => {
                        const f = fechaTablero(r.created_at)
                        return f ? <>{f.dia}<span className="block text-[11px] text-ink-40">{f.hora}</span></> : '—'
                      })()}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {r.sf_sync_estado === 'sincronizado'
                        ? <span title="Sincronizado"><CheckCircle2 className="w-4 h-4 text-success-150" strokeWidth={2} aria-label="Sincronizado" /></span>
                        : r.sf_sync_estado === 'error'
                          ? <span title={r.sf_sync_error ?? 'Error de sincronización'}><AlertCircle className="w-4 h-4 text-error-150" strokeWidth={2} aria-label="Error de sincronización" /></span>
                          : <span title="Pendiente"><Clock className="w-4 h-4 text-warning-150" strokeWidth={2} aria-label="Pendiente" /></span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
