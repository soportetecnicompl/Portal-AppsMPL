'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CalendarDays, Check, CircleCheck, Info, Plus, TriangleAlert, X,
} from 'lucide-react'
import type { SolicitudConPersona } from '@/lib/rrhh/solicitudes'
import type { Colaborador } from '@/lib/rrhh/types'
import { ESTADO_SOLICITUD_META, puedeAccionar, type EstadoSolicitud } from '@/lib/rrhh/estados-solicitud'
import { crearSolicitud, resolverSolicitud } from '@/lib/rrhh/solicitudes-actions'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

const TIPOS = [
  { v: 'vacaciones', l: 'Vacaciones' },
  { v: 'permiso_con_sueldo', l: 'Permiso con sueldo' },
  { v: 'permiso_sin_sueldo', l: 'Permiso sin sueldo' },
  { v: 'home_office', l: 'Home office' },
] as const

interface Props {
  solicitudes: SolicitudConPersona[]
  colaboradores: Colaborador[]
  aniosFaltantes: number[]
  miEmail: string
  hoy: string
  puedeAprobar: boolean
  puedeCrear: boolean
  puedeEditar: boolean
}

export function SolicitudesView({
  solicitudes, colaboradores, aniosFaltantes, miEmail, hoy,
  puedeAprobar, puedeCrear, puedeEditar,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [filtro, setFiltro] = useState<'pendiente' | 'todas'>('pendiente')
  const [nueva, setNueva] = useState({
    employeeId: '', tipo: 'vacaciones' as (typeof TIPOS)[number]['v'],
    desde: '', hasta: '', motivo: '',
  })
  const [resolviendo, setResolviendo] = useState<{ s: SolicitudConPersona; a: EstadoSolicitud } | null>(null)
  const [nota, setNota] = useState('')

  const visibles = useMemo(
    () => filtro === 'todas' ? solicitudes : solicitudes.filter(s => s.estado === filtro),
    [solicitudes, filtro],
  )

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 7000)
  }

  function resolver(s: SolicitudConPersona, a: EstadoSolicitud, resolucion: string) {
    startTransition(async () => {
      const r = await resolverSolicitud(s.id, a, resolucion)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Solicitud de ${s.colaborador} ${ESTADO_SOLICITUD_META[a].label.toLowerCase()}`)
      setResolviendo(null); setNota('')
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25' : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      {/*
        Sin los feriados de un año, el conteo de días hábiles da MÁS días de los reales y el número
        sale plausible: nadie lo notaría. Las acciones lo rechazan; esto lo avisa antes.
      */}
      {aniosFaltantes.length > 0 && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            Falta cargar los feriados de <strong className="text-warning-200">{aniosFaltantes.join(' y ')}</strong>.
            Sin ellos el conteo de días hábiles daría más días de los reales, así que crear y
            aprobar solicitudes en esos años está bloqueado. Los fijos ya están sembrados; faltan
            los móviles — Semana Santa y Semana Morazánica.
          </p>
        </div>
      )}

      {puedeCrear && (
        <section className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">Nueva solicitud</h2>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_9rem_9rem]">
            {puedeEditar ? (
              <select className={INP} value={nueva.employeeId}
                onChange={e => setNueva(n => ({ ...n, employeeId: e.target.value }))}>
                <option value="">Colaborador…</option>
                {colaboradores.map(c => (
                  <option key={c.id} value={c.id}>{c.first_name} {c.last_name}</option>
                ))}
              </select>
            ) : (
              // Un colaborador solo se solicita a sí mismo: su alcance es 'propio', así que la
              // lista trae exactamente una persona y no hay nada que elegir.
              <input className={INP} disabled
                value={colaboradores[0] ? `${colaboradores[0].first_name} ${colaboradores[0].last_name}` : ''} />
            )}
            <select className={INP} value={nueva.tipo}
              onChange={e => setNueva(n => ({ ...n, tipo: e.target.value as typeof n.tipo }))}>
              {TIPOS.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
            </select>
            <input type="date" className={INP} value={nueva.desde} min={hoy}
              onChange={e => setNueva(n => ({ ...n, desde: e.target.value }))} />
            <input type="date" className={INP} value={nueva.hasta} min={nueva.desde || hoy}
              onChange={e => setNueva(n => ({ ...n, hasta: e.target.value }))} />
          </div>
          <div className="flex flex-wrap gap-2">
            <input className={`${INP} flex-1 min-w-[12rem]`} placeholder="Motivo (opcional)"
              value={nueva.motivo} onChange={e => setNueva(n => ({ ...n, motivo: e.target.value }))} />
            <button
              disabled={isPending || !nueva.desde || !nueva.hasta}
              onClick={() => startTransition(async () => {
                const employeeId = puedeEditar ? nueva.employeeId : colaboradores[0]?.id
                if (!employeeId) { mostrar('Elegí un colaborador', false); return }
                const r = await crearSolicitud({ ...nueva, employeeId })
                if (!r.ok) { mostrar(r.error, false); return }
                mostrar('Solicitud creada y enviada a aprobación')
                setNueva({ employeeId: '', tipo: 'vacaciones', desde: '', hasta: '', motivo: '' })
                router.refresh()
              })}
              className="px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Solicitar
            </button>
          </div>
        </section>
      )}

      <div className="flex gap-1 border-b border-brand-10">
        {(['pendiente', 'todas'] as const).map(f => (
          <button key={f} onClick={() => setFiltro(f)}
            aria-current={filtro === f ? 'page' : undefined}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              filtro === f ? 'border-brand text-brand-100' : 'border-transparent text-ink-60 hover:text-ink-100'
            }`}>
            {f === 'pendiente' ? 'Pendientes' : 'Todas'}
            <span className="ml-1.5 text-xs text-ink-40 tabular-nums">
              {f === 'pendiente' ? solicitudes.filter(s => s.estado === 'pendiente').length : solicitudes.length}
            </span>
          </button>
        ))}
      </div>

      {visibles.length === 0 ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <CalendarDays className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-60">
            {filtro === 'pendiente' ? 'No hay solicitudes pendientes.' : 'No hay solicitudes todavía.'}
          </p>
        </div>
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {visibles.map(s => {
            const meta = ESTADO_SOLICITUD_META[s.estado]
            const esPropia = s.solicitante_email.trim().toLowerCase() === miEmail.trim().toLowerCase()
            // Se consulta la MISMA función que valida en el servidor, así que el botón no aparece
            // cuando la acción va a rechazarse — incluida la regla de la solicitud propia.
            const puedeOk = puedeAccionar(s, 'aprobada', { email: miEmail, canApprove: puedeAprobar, canEdit: puedeEditar }).ok
            const puedeNo = puedeAccionar(s, 'rechazada', { email: miEmail, canApprove: puedeAprobar, canEdit: puedeEditar }).ok

            return (
              <li key={s.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-ink-100">
                    {s.colaborador}
                    <span className="text-ink-60"> · {TIPOS.find(t => t.v === s.tipo)?.l ?? s.tipo}</span>
                  </span>
                  <span className="block text-xs text-ink-60">
                    {s.desde} a {s.hasta} · <strong className="text-ink-100 tabular-nums">{s.dias_habiles}</strong> días hábiles
                    {s.motivo && ` · ${s.motivo}`}
                  </span>
                  {s.resolucion && (
                    <span className="block text-xs text-ink-40 mt-0.5">
                      {s.aprobador_email}: {s.resolucion}
                    </span>
                  )}
                </span>
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${meta.bg} ${meta.color}`}>
                  {meta.label}
                </span>

                {s.estado === 'pendiente' && esPropia && !puedeOk && (
                  <span className="text-[10px] text-ink-40 flex items-center gap-1 shrink-0">
                    <Info className="w-3 h-3" strokeWidth={2} aria-hidden />
                    La tuya la resuelve otra persona
                  </span>
                )}

                {(puedeOk || puedeNo) && (
                  <span className="flex items-center gap-1 shrink-0">
                    {puedeOk && (
                      <button onClick={() => setResolviendo({ s, a: 'aprobada' })} disabled={isPending}
                        className="p-1.5 rounded-sm text-success-150 hover:bg-success-10 transition-colors"
                        aria-label={`Aprobar la solicitud de ${s.colaborador}`}>
                        <Check className="w-4 h-4" strokeWidth={2.5} aria-hidden />
                      </button>
                    )}
                    {puedeNo && (
                      <button onClick={() => setResolviendo({ s, a: 'rechazada' })} disabled={isPending}
                        className="p-1.5 rounded-sm text-error-150 hover:bg-error-10 transition-colors"
                        aria-label={`Rechazar la solicitud de ${s.colaborador}`}>
                        <X className="w-4 h-4" strokeWidth={2.5} aria-hidden />
                      </button>
                    )}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {resolviendo && (
        <div className="fixed inset-0 bg-black-100/40 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true">
          <div className="bg-ink-0 rounded-md shadow-12 max-w-md w-full p-5 space-y-3">
            <h3 className="text-subtitle text-brand-100">
              {resolviendo.a === 'aprobada' ? 'Aprobar' : 'Rechazar'} la solicitud de {resolviendo.s.colaborador}
            </h3>
            <p className="text-sm text-ink-60 leading-relaxed">
              {resolviendo.s.desde} a {resolviendo.s.hasta} ·{' '}
              <strong className="text-ink-100">{resolviendo.s.dias_habiles} días hábiles</strong> de{' '}
              {TIPOS.find(t => t.v === resolviendo.s.tipo)?.l}.
              {resolviendo.a === 'aprobada' && ' Al aprobar se registran las ausencias día por día.'}
            </p>
            <textarea className={`${INP} w-full h-20 resize-none`} value={nota}
              onChange={e => setNota(e.target.value)}
              placeholder={resolviendo.a === 'aprobada' ? 'Nota (opcional)' : 'Motivo del rechazo'} />
            <div className="flex gap-2 justify-end">
              <button onClick={() => { setResolviendo(null); setNota('') }}
                className="px-3 py-2 text-sm text-ink-60 hover:text-ink-100">Cancelar</button>
              <button
                disabled={isPending}
                onClick={() => resolver(resolviendo.s, resolviendo.a, nota)}
                className={`px-4 py-2 rounded-sm text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30 ${
                  resolviendo.a === 'aprobada' ? 'bg-success-150' : 'bg-error-150'
                }`}
              >
                {resolviendo.a === 'aprobada' ? 'Aprobar' : 'Rechazar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
