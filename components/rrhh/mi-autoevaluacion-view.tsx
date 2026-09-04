'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Send, TriangleAlert, UserPen } from 'lucide-react'
import { ESCALA_MAX, ESCALA_MIN } from '@/lib/rrhh/desempeno'
import type { MiAutoevaluacion } from '@/lib/rrhh/autoevaluacion-server'
import {
  enviarAutoevaluacion, guardarAutoevaluacion,
} from '@/lib/rrhh/autoevaluacion-actions'

/**
 * La autoevaluación del colaborador.
 *
 * ── Qué NO se ve acá ──
 * La nota de la jefatura, su comentario y su plan de acción. No es que estén ocultos: no llegaron.
 * `getMisAutoevaluaciones` pide una lista corta de columnas que no los incluye (ver ese archivo).
 * Lo que no se pide, no viaja.
 *
 * ── Por qué enviar es irreversible, y se dice antes ──
 * Al enviar, la autoevaluación se cierra. Es lo que la vuelve una opinión: si se pudiera cambiar
 * después de ver la nota del jefe, dejaría de ser la versión propia. La pantalla lo advierte
 * ANTES del botón, no en un mensaje de confirmación que nadie lee.
 */

const ESCALA = Array.from({ length: ESCALA_MAX - ESCALA_MIN + 1 }, (_, i) => ESCALA_MIN + i)

export function MiAutoevaluacionView({ abiertas }: { abiertas: MiAutoevaluacion[] }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (abiertas.length === 0) return null

  return (
    <div className="space-y-4">
      {abiertas.map(a => (
        <Una key={a.evaluacionId} a={a} isPending={isPending} error={error}
             onGuardar={(competenciaId, calificacion, comentario) => {
               setError(null)
               startTransition(async () => {
                 const r = await guardarAutoevaluacion(a.evaluacionId, {
                   competenciaId, calificacion, comentario,
                 })
                 if (!r.ok) { setError(r.error); return }
                 router.refresh()
               })
             }}
             onEnviar={() => {
               setError(null)
               startTransition(async () => {
                 const r = await enviarAutoevaluacion(a.evaluacionId)
                 if (!r.ok) { setError(r.error); return }
                 router.refresh()
               })
             }} />
      ))}
    </div>
  )
}

function Una({
  a, isPending, error, onGuardar, onEnviar,
}: {
  a: MiAutoevaluacion
  isPending: boolean
  error: string | null
  onGuardar: (competenciaId: string, calificacion: number, comentario: string) => void
  onEnviar: () => void
}) {
  const mias = new Map(a.misRespuestas.map(r => [r.competencia_nombre, r]))
  const completa = a.progreso.faltan.length === 0 && a.progreso.total > 0

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <header className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60 flex items-center gap-1.5">
          <UserPen className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          Tu autoevaluación · {a.periodo}
        </h2>
        {a.enviada
          ? <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-success-10 text-success-150">Enviada</span>
          : <span className="text-xs text-ink-40 tabular-nums">
              {a.progreso.respondidas} de {a.progreso.total}
            </span>}
      </header>

      <div className="p-4 space-y-3">
        {a.enviada ? (
          <p className="text-sm text-ink-60 leading-relaxed flex items-start gap-2">
            <CircleCheck className="w-4 h-4 text-success-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            <span>
              Ya la enviaste. Cuando tu jefatura envíe la suya vas a poder ver las dos columnas
              juntas y firmar.
            </span>
          </p>
        ) : (
          <p className="text-sm text-ink-60 leading-relaxed">
            Calificá cada competencia con la misma escala que usa tu jefatura, del {ESCALA_MIN} al{' '}
            {ESCALA_MAX}. Lo que escribas queda guardado a medida que lo elegís.
          </p>
        )}

        <ul className="divide-y divide-brand-10 border-y border-brand-10">
          {a.catalogo.filter(c => c.activo).map(c => {
            const mia = mias.get(c.nombre)
            return (
              <li key={c.id} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="text-sm text-ink-100 min-w-0 flex-1">{c.nombre}</span>
                <span className="flex gap-1 shrink-0">
                  {ESCALA.map(n => (
                    <button
                      key={n} type="button"
                      disabled={a.enviada || isPending}
                      aria-label={`${c.nombre}: ${n}`}
                      aria-pressed={mia?.calificacion === n}
                      onClick={() => onGuardar(c.id, n, mia?.comentario ?? '')}
                      className={`w-8 h-8 rounded-sm text-sm font-semibold transition-colors disabled:opacity-60 ${
                        mia?.calificacion === n
                          ? 'bg-brand-100 text-ink-0'
                          : 'bg-page text-ink-60 hover:bg-brand-10'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </span>
              </li>
            )
          })}
        </ul>

        {error && (
          <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-3 py-2 leading-relaxed"
             role="alert">
            {error}
          </p>
        )}

        {!a.enviada && (
          <>
            {/*
              La advertencia va ANTES del botón y no en un diálogo de confirmación: un "¿estás
              seguro?" se acepta sin leerlo, y esto es lo único irreversible de la pantalla.
            */}
            <p className="text-xs text-warning-150 bg-warning-10 border border-warning-150/25 rounded-sm px-3 py-2 flex items-start gap-1.5 leading-relaxed">
              <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
              <span>
                Al enviarla ya no se puede cambiar. Es lo que hace que sea tu versión y no un ajuste
                después de ver la nota de tu jefatura.
              </span>
            </p>
            <button type="button" onClick={onEnviar} disabled={!completa || isPending}
                    className="px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30 inline-flex items-center gap-1.5">
              <Send className="w-4 h-4" strokeWidth={2} aria-hidden />
              {isPending ? 'Enviando…' : 'Enviar mi autoevaluación'}
            </button>
            {!completa && a.progreso.total > 0 && (
              <p className="text-xs text-ink-40">
                Te faltan {a.progreso.faltan.length}: {a.progreso.faltan.join(', ')}.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  )
}
