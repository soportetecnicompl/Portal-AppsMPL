'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileText } from 'lucide-react'
import { ESTADO_META } from '@/lib/reclamos/estados'
import type { Reclamo, ReclamoTipo, EstadoReclamo } from '@/lib/reclamos/types'

// Mapea el color del catálogo a clases de badge de tipo
const TIPO_COLOR: Record<string, string> = {
  teal:   'bg-teal-50 text-teal-700 border-teal-200',
  cyan:   'bg-cyan-50 text-cyan-700 border-cyan-200',
  blue:   'bg-blue-50 text-blue-700 border-blue-200',
  orange: 'bg-orange-50 text-orange-700 border-orange-200',
  purple: 'bg-purple-50 text-purple-700 border-purple-200',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  rose:   'bg-rose-50 text-rose-700 border-rose-200',
  gray:   'bg-gray-100 text-gray-600 border-gray-200',
}
const tipoColor = (c: string) => TIPO_COLOR[c] ?? TIPO_COLOR.gray

function diasDesde(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
}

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
  const [tipoFiltro, setTipoFiltro] = useState<string>('todos')
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoReclamo | 'todos'>('todos')
  const [q, setQ] = useState('')

  const tipoById = Object.fromEntries(tipos.map(t => [t.id, t]))

  const filtrados = reclamos.filter(r => {
    const mTipo = tipoFiltro === 'todos' || r.tipo_id === tipoFiltro
    const mEstado = estadoFiltro === 'todos' || r.estado === estadoFiltro
    const texto = q.trim().toLowerCase()
    const mQ = !texto || [r.numero, r.asegurado_nombre, r.asegurado_identidad, r.poliza_numero, r.afectado_nombre]
      .some(v => (v ?? '').toLowerCase().includes(texto))
    return mTipo && mEstado && mQ
  })

  const contarTipo = (id: string) => (id === 'todos' ? reclamos.length : reclamos.filter(r => r.tipo_id === id).length)
  const contarEstado = (e: EstadoReclamo | 'todos') => (e === 'todos' ? reclamos.length : reclamos.filter(r => r.estado === e).length)

  return (
    <div>
      {/* Chips por tipo */}
      <div className="flex gap-2 mb-3 flex-wrap">
        <button
          onClick={() => setTipoFiltro('todos')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors ${
            tipoFiltro === 'todos' ? 'bg-brand text-ink-0 border-brand' : 'bg-ink-0 text-ink-60 border-brand-10 hover:border-brand-30 hover:text-brand-100'
          }`}
        >
          Todos
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${tipoFiltro === 'todos' ? 'bg-brand-hover text-ink-0' : 'bg-ink-10 text-ink-60'}`}>{contarTipo('todos')}</span>
        </button>
        {tipos.map(t => {
          const active = tipoFiltro === t.id
          return (
            <button
              key={t.id}
              onClick={() => setTipoFiltro(t.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors ${
                active ? tipoColor(t.color) + ' ring-2 ring-offset-1 ring-current' : 'bg-ink-0 text-ink-60 border-brand-10 hover:border-brand-30 hover:text-brand-100'
              }`}
            >
              <span>{t.emoji}</span>{t.nombre}
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-ink-0/60">{contarTipo(t.id)}</span>
            </button>
          )
        })}
      </div>

      {/* Filtros por estado + buscador */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <button
          onClick={() => setEstadoFiltro('todos')}
          className={`px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors ${
            estadoFiltro === 'todos' ? 'bg-brand text-ink-0 border-brand' : 'bg-ink-0 text-ink-60 border-brand-10 hover:border-brand-30 hover:text-brand-100'
          }`}
        >
          Todos los estados <span className="text-[10px]">({contarEstado('todos')})</span>
        </button>
        {ESTADOS.map(e => {
          const m = ESTADO_META[e]
          const active = estadoFiltro === e
          return (
            <button
              key={e}
              onClick={() => setEstadoFiltro(e)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors ${
                active ? 'bg-brand text-ink-0 border-brand' : 'bg-ink-0 text-ink-60 border-brand-10 hover:border-brand-30 hover:text-brand-100'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-ink-0' : m.dot}`} />
              {m.label}
              <span className="text-[10px]">({contarEstado(e)})</span>
            </button>
          )
        })}
        <input
          className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-56 ml-auto"
          placeholder="🔍 Buscar (número, asegurado, póliza...)"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>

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
                <th className="px-4 py-3 font-semibold">Días</th>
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
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-100">{r.numero}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${tipoColor(t?.color ?? 'gray')}`}>
                        {t?.emoji} {t?.nombre ?? r.tipo_id}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-brand-100">
                      {r.afectado_nombre || r.asegurado_nombre || '—'}
                      {r.asegurado_identidad && <span className="block text-[11px] text-ink-40">{r.asegurado_identidad}</span>}
                    </td>
                    <td className="px-4 py-3 text-ink-60">{r.poliza_numero || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${em.bg} ${em.color}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${em.dot}`} />{em.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-60">{r.agente_email || <span className="text-ink-40">Sin asignar</span>}</td>
                    <td className="px-4 py-3 text-ink-60">{diasDesde(r.created_at)}d</td>
                    <td className="px-4 py-3">
                      {r.sf_sync_estado === 'sincronizado' ? <span title="Sincronizado">☁️</span>
                        : r.sf_sync_estado === 'error' ? <span title={r.sf_sync_error ?? 'Error de sincronización'}>⚠️</span>
                        : <span className="text-[11px] text-warning-150" title="Aún no sincronizado con Salesforce">pendiente</span>}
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
