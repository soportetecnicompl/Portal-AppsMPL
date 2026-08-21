'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { XCircle, AlertTriangle, ExternalLink } from 'lucide-react'
import { ESTADO_META, transicionesValidas } from '@/lib/reclamos/estados'
import { cambiarEstado, agregarNota, reintentarSincronizacionAction } from '@/lib/reclamos/actions'
import { armarDatosReclamo, linkCaseSalesforce } from '@/lib/reclamos/copiar-datos'
import { AdjuntosDrop } from '@/components/reclamos/adjuntos-drop'
import { BotonCopiar } from '@/components/reclamos/boton-copiar'
import type { Reclamo, ReclamoTipo, ReclamoNota, ReclamoAdjunto, EstadoReclamo } from '@/lib/reclamos/types'

const NOTA_META: Record<ReclamoNota['tipo'], { icon: string; label: string }> = {
  nota:          { icon: '💬', label: 'Nota' },
  cambio_estado: { icon: '🔄', label: 'Cambio de estado' },
  sistema:       { icon: '⚙️', label: 'Sistema' },
}

function fecha(iso: string) {
  return new Date(iso).toLocaleString('es-HN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

interface Props {
  reclamo: Reclamo
  tipo: ReclamoTipo | null
  notas: ReclamoNota[]
  adjuntos: ReclamoAdjunto[]
  canEdit: boolean
  esAdmin: boolean
}

export function DetalleView({ reclamo, tipo, notas, adjuntos, canEdit, esAdmin }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const [nota, setNota] = useState('')
  const [confirmandoReintento, setConfirmandoReintento] = useState(false)

  const em = ESTADO_META[reclamo.estado]
  const siguientes = transicionesValidas(reclamo.estado, esAdmin)
  const datos = reclamo.datos_tipo as { diagnostico?: string; total?: number }
  const linkSalesforce = linkCaseSalesforce(reclamo.sf_case_id)
  const datosParaCopiar = armarDatosReclamo({
    caso: reclamo.sf_reclamo_id,
    paciente: reclamo.afectado_nombre,
    titular: reclamo.asegurado_nombre,
    identidad: reclamo.asegurado_identidad,
    poliza: reclamo.poliza_numero,
    aseguradora: reclamo.aseguradora,
    diagnostico: datos.diagnostico,
    monto: typeof datos.total === 'number' ? datos.total : null,
    fecha_gasto: reclamo.fecha_gasto,
  })

  function cambiar(siguiente: EstadoReclamo) {
    setError('')
    startTransition(async () => {
      const res = await cambiarEstado(reclamo.id, siguiente)
      if ('error' in res) { setError(res.error); return }
      router.refresh()
    })
  }

  function reintentarEnvio() {
    setError('')
    startTransition(async () => {
      const res = await reintentarSincronizacionAction(reclamo.id)
      setConfirmandoReintento(false)
      if (!res.ok) { setError(res.error); return }
      router.refresh()
    })
  }

  function enviarNota() {
    if (!nota.trim()) return
    setError('')
    startTransition(async () => {
      const res = await agregarNota(reclamo.id, nota.trim())
      if ('error' in res) { setError(res.error); return }
      setNota('')
      router.refresh()
    })
  }

  return (
    <div className="mt-3">
      {/* Cabecera */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-sm font-semibold text-brand-100">{reclamo.numero}</span>
            {tipo && <span className="text-xs text-ink-60">{tipo.emoji} {tipo.nombre}</span>}
          </div>
          <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border ${em.bg} ${em.color}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${em.dot}`} />{em.label}
          </span>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {reclamo.sf_sync_estado === 'pendiente' && (
            <span className="text-xs text-warning-150 bg-warning-10 border border-warning-150/20 rounded-full px-2 py-0.5">Pendiente de Salesforce</span>
          )}
          {reclamo.sf_sync_estado === 'sincronizado' && reclamo.sf_reclamo_id && (
            <span className="text-xs text-success-150 bg-success-10 border border-success-150/20 rounded-full px-2 py-0.5">Salesforce: {reclamo.sf_reclamo_id}</span>
          )}
          <div className="flex items-center gap-2">
            {linkSalesforce && (
              <a
                href={linkSalesforce}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-sm border border-brand-10 text-brand-100 bg-ink-0 hover:bg-brand-10/40 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Abrir en Salesforce
              </a>
            )}
            <BotonCopiar texto={datosParaCopiar} />
          </div>
        </div>
      </div>

      {reclamo.sf_sync_estado === 'error' && canEdit && (
        <div className="bg-error-10 border border-error-100/20 rounded-sm px-3 py-2 mb-4">
          <p className="text-xs text-error-150 font-semibold">No se envió a Salesforce</p>
          {reclamo.sf_sync_error && <p className="text-[11px] text-error-100 mt-0.5">{reclamo.sf_sync_error}</p>}
          {confirmandoReintento ? (
            <div className="mt-2">
              <p className="inline-flex items-start gap-1.5 text-[11px] text-error-150 mb-2">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                Si el envío anterior sí llegó a Salesforce antes de fallar (por ejemplo, por un tiempo de espera agotado), reintentar creará un caso duplicado y repetirá los archivos en Drive. Verifica en Salesforce si tienes duda antes de continuar.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={reintentarEnvio}
                  disabled={isPending}
                  className="text-xs font-semibold text-ink-0 bg-error-150 hover:bg-error-100 px-3 py-1.5 rounded-sm disabled:opacity-50 transition-colors"
                >
                  {isPending ? 'Reintentando...' : 'Confirmar reintento'}
                </button>
                <button
                  onClick={() => setConfirmandoReintento(false)}
                  disabled={isPending}
                  className="text-xs font-semibold text-ink-60 border border-brand-10 hover:bg-page px-3 py-1.5 rounded-sm disabled:opacity-50 transition-colors"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmandoReintento(true)}
              disabled={isPending}
              className="mt-2 text-xs font-semibold text-ink-0 bg-brand-hover hover:bg-brand px-3 py-1.5 rounded-sm disabled:opacity-50 transition-colors"
            >
              Reintentar envío
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="inline-flex items-center gap-1.5 text-xs text-error-150 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2 mb-4">
          <XCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {error}
        </p>
      )}

      {/* Cambiar estado */}
      {canEdit && siguientes.length > 0 && (
        <div className="flex gap-2 flex-wrap mb-6">
          {siguientes.map(s => (
            <button key={s} onClick={() => cambiar(s)} disabled={isPending}
              className="text-xs font-semibold px-3 py-1.5 rounded-sm bg-brand-hover hover:bg-brand text-ink-0 disabled:opacity-50">
              → {ESTADO_META[s].label}
            </button>
          ))}
        </div>
      )}

      {/* Datos */}
      <div className="grid grid-cols-2 gap-3 mb-6">
        <Campo label="Afectado">{reclamo.afectado_nombre || '—'}</Campo>
        <Campo label="Titular / asegurado">{reclamo.asegurado_nombre || '—'}</Campo>
        <Campo label="Identidad">{reclamo.asegurado_identidad || '—'}</Campo>
        <Campo label="Póliza">{reclamo.poliza_numero || '—'}</Campo>
        <Campo label="Aseguradora">{reclamo.aseguradora || '—'}</Campo>
        <Campo label="Diagnóstico">{datos.diagnostico ?? '—'}</Campo>
        <Campo label="Monto facturado">{typeof datos.total === 'number' ? `L. ${datos.total.toLocaleString('es-HN', { minimumFractionDigits: 2 })}` : '—'}</Campo>
        <Campo label="Fecha del gasto">{reclamo.fecha_gasto ?? 'No registrada'}</Campo>
      </div>

      {/* Documentos */}
      <section className="mb-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-60 mb-2">Documentos</h2>
        <AdjuntosDrop reclamoId={reclamo.id} iniciales={adjuntos} />
      </section>

      {/* Bitácora */}
      <h2 className="text-sm font-bold text-brand-100 mb-3">Bitácora</h2>
      {canEdit && (
        <div className="flex gap-2 mb-4">
          <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm w-full bg-ink-0 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10"
            placeholder="Agregar una nota..." value={nota} onChange={e => setNota(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') enviarNota() }} />
          <button onClick={enviarNota} disabled={!nota.trim() || isPending}
            className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 rounded-sm disabled:opacity-40 whitespace-nowrap">Agregar</button>
        </div>
      )}
      <div className="space-y-3">
        {notas.length === 0 ? (
          <p className="text-sm text-ink-60">Sin movimientos todavía.</p>
        ) : notas.map(n => {
          const meta = NOTA_META[n.tipo]
          return (
            <div key={n.id} className="flex gap-3">
              <span className="text-lg leading-none mt-0.5">{meta.icon}</span>
              <div className="flex-1 bg-page border border-brand-10 rounded-md px-3 py-2">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs font-semibold text-brand-100">{n.autor_email || 'Sistema'}</span>
                  <span className="text-[10px] text-ink-40">{fecha(n.created_at)}</span>
                </div>
                <p className="text-sm text-brand-100 whitespace-pre-wrap">{n.contenido}</p>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-page rounded-sm p-3 border border-brand-10">
      <p className="text-[10px] font-bold uppercase tracking-widest text-ink-60 mb-1">{label}</p>
      <div className="text-sm text-brand-100">{children}</div>
    </div>
  )
}
