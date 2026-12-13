'use client'
import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CircleCheck, TriangleAlert } from 'lucide-react'
import { Button, clasesBoton } from '@/components/ui/button'
import { EXPLICACION_NO_FIRMABLE, puedeFirmarEvaluacion } from '@/lib/rrhh/evaluaciones/firma'
import type { CeldaLado, FilaComparada } from '@/lib/rrhh/evaluaciones/firma'
import { COMENTARIO_MAX } from '@/lib/rrhh/evaluaciones/respuestas'
import { firmarEvaluacionRecibida } from '@/lib/rrhh/evaluaciones/recibida-actions'
import type { RecibidaDe } from '@/lib/rrhh/evaluaciones/recibida-server'

/**
 * «Tu evaluación»: lo que tu líder envió sobre ti, lado a lado con tu autoevaluación, y la firma.
 *
 * Del servidor solo se importan TIPOS (los módulos son `server-only`); la acción es `'use server'`.
 * La vista muestra únicamente lo que `getRecibida` devolvió: nunca lee datos de evaluaciones al líder.
 * Sin nota global: solo promedios por sección, uno por lado.
 */

const RAIZ = '/portales/rrhh/mis-evaluaciones'
const SIN_INFO = 'No cuento con información suficiente'
const SIN_COMENTARIOS = 'Sin comentarios'
const ERROR_RED = 'No se pudo firmar tu evaluación. Revisa tu conexión e intenta de nuevo.'

const fechaLarga = (iso: string) =>
  new Date(iso).toLocaleDateString('es-HN', { timeZone: 'America/Tegucigalpa', day: 'numeric', month: 'long', year: 'numeric' })

/** Lo que ese lado respondió, como texto corto. */
function textoDeCelda(f: FilaComparada, c: CeldaLado | null): string {
  if (c === null) return 'No aplica'
  if (f.tipo === 'texto') return c.comentario.trim() ? c.comentario : 'Sin respuesta'
  if (c.sinInfo) return SIN_INFO
  if (c.valor === null) return 'Sin respuesta'
  if (f.tipo === 'niveles') {
    const label = f.niveles[c.valor - 1]
    return label ? `${c.valor}. ${label}` : `${c.valor}`
  }
  return `${c.valor} de 5`
}

function Columna({ titulo, fila, celda }: { titulo: string; fila: FilaComparada; celda: CeldaLado | null }) {
  const texto = textoDeCelda(fila, celda)
  const sinValor = celda === null || texto === 'Sin respuesta'
  const comentario = fila.tipo !== 'texto' && celda?.comentario.trim() ? celda.comentario : null
  return (
    <div role="group" aria-label={titulo} className="rounded-md bg-ink-10 px-3 py-2.5 space-y-1">
      <p aria-hidden className="text-xs font-semibold text-ink-60">{titulo}</p>
      <p className={`text-sm whitespace-pre-wrap ${sinValor || celda?.sinInfo ? 'text-ink-60' : 'text-ink-100 font-medium'}`}>{texto}</p>
      {comentario && <p className="text-xs text-ink-60 whitespace-pre-wrap">{comentario}</p>}
    </div>
  )
}

function Nota({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <section className="space-y-1.5">
      <h2 className="text-subtitle text-brand-100">{titulo}</h2>
      <p className="text-sm text-ink-100 whitespace-pre-wrap bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
        {texto.trim() ? texto : <span className="text-ink-60">{SIN_COMENTARIOS}</span>}
      </p>
    </section>
  )
}

function Dialogo({ titulo, children, confirmar, cargando, onConfirmar, onVolver }: {
  titulo: string; children: React.ReactNode; confirmar: string; cargando: boolean
  onConfirmar: () => void; onVolver: () => void
}) {
  const id = useId()
  const volver = useRef<HTMLButtonElement>(null)
  useEffect(() => { volver.current?.focus() }, [])
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink-100/40 p-4"
      onKeyDown={e => { if (e.key === 'Escape' && !cargando) onVolver() }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={id} className="w-full max-w-md bg-ink-0 rounded-md border border-brand-10 p-5 space-y-3 shadow-lg">
        <h2 id={id} className="text-subtitle text-brand-100">{titulo}</h2>
        <div className="text-sm text-ink-60 space-y-1.5">{children}</div>
        <div className="flex justify-end gap-2 pt-1">
          <Button ref={volver} variante="secundario" tamano="tactil" onClick={onVolver} disabled={cargando}>Volver</Button>
          <Button variante="primario" tamano="tactil" onClick={onConfirmar} cargando={cargando}>{confirmar}</Button>
        </div>
      </div>
    </div>
  )
}

export function RecibidaView({ datos }: { datos: RecibidaDe }) {
  const { asignacionId, ciclo, lider, filas, promedios } = datos
  const [firmadaEl, setFirmadaEl] = useState<string | null>(datos.firmadaEl)
  const [comentarioFirmado, setComentarioFirmado] = useState(datos.comentarioColaborador)
  const [comentario, setComentario] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const firmando = useRef(false)

  const firmada = firmadaEl !== null
  const puedeFirmar = datos.puedeFirmar && !firmada
  const decision = puedeFirmarEvaluacion({
    esElEvaluado: true, tipo: 'equipo', estado: 'enviada', firmadaEl,
    esLaMasReciente: datos.esLaMasReciente, autoevaluacionEnviada: datos.autoevaluacionEnviada, estadoCiclo: ciclo.estado,
  })
  const motivo = !firmada && !puedeFirmar
    ? (decision.ok ? 'No puedes firmar esta evaluación por ahora.' : EXPLICACION_NO_FIRMABLE[decision.motivo])
    : null

  const confirmarFirma = async () => {
    if (firmando.current) return
    firmando.current = true
    setTrabajando(true)
    try {
      let r
      try {
        r = await firmarEvaluacionRecibida(asignacionId, { comentario })
      } catch {
        r = { ok: false as const, error: ERROR_RED }
      }
      setConfirmando(false)
      if (!r.ok) { setError(r.error); return }
      setError(null)
      setComentarioFirmado(comentario.trim())
      setFirmadaEl(r.firmadaEl)
    } finally {
      firmando.current = false
      setTrabajando(false)
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Link
        href={RAIZ}
        className="inline-flex items-center gap-1.5 text-sm text-brand-100 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ArrowLeft className="w-4 h-4" strokeWidth={2} aria-hidden />Mis evaluaciones
      </Link>

      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-title text-brand-100">Evaluación de {lider.nombre}</h1>
          {firmada && (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-10 text-success-200 text-xs font-medium px-2.5 py-1">
              <CircleCheck className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />Firmada
            </span>
          )}
        </div>
        {lider.puesto && <p className="text-sm text-ink-60">{lider.puesto}</p>}
        <p className="text-sm text-ink-60">{ciclo.nombre}</p>
        <p className="text-xs text-ink-60">Enviada el {fechaLarga(datos.enviadaEl)}</p>
      </header>

      {promedios.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-subtitle text-brand-100">Resumen por sección</h2>
          <div className="bg-ink-0 border border-brand-10 rounded-md overflow-x-auto">
            <table aria-label="Promedios por sección" className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-60">
                  <th scope="col" className="px-4 py-2 font-semibold">Sección</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Tu autoevaluación</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Tu líder</th>
                </tr>
              </thead>
              <tbody>
                {promedios.map(p => (
                  <tr key={p.seccion} className="border-t border-brand-10">
                    <th scope="row" className="px-4 py-2 text-left font-medium text-ink-100">{p.seccion}</th>
                    <td className={`px-4 py-2 ${p.auto === null ? 'text-ink-60' : 'text-ink-100 font-medium'}`}>{p.auto ?? 'Sin datos'}</td>
                    <td className={`px-4 py-2 ${p.lider === null ? 'text-ink-60' : 'text-ink-100 font-medium'}`}>{p.lider ?? 'Sin datos'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-subtitle text-brand-100">Pregunta por pregunta</h2>
        {filas.map(f => (
          <article key={f.preguntaId} aria-label={f.texto} className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-3">
            <div>
              <p className="text-xs text-ink-60">{f.seccion}</p>
              <p className="text-sm font-medium text-ink-100">{f.texto}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Columna titulo="Tu autoevaluación" fila={f} celda={f.auto} />
              <Columna titulo="Tu líder" fila={f} celda={f.lider} />
            </div>
          </article>
        ))}
      </section>

      <Nota titulo="Comentario de tu líder" texto={datos.comentarioJefatura} />
      <Nota titulo="Plan de acción" texto={datos.planAccion} />

      <section aria-labelledby="recibida-firma" className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-3">
        <h2 id="recibida-firma" className="text-subtitle text-brand-100">Tu firma</h2>
        {firmada ? (
          <div className="space-y-2">
            <p className="text-sm text-ink-100">Firmada el {fechaLarga(firmadaEl)}</p>
            <div className="space-y-1">
              <p className="text-sm font-medium text-ink-100">Tu comentario</p>
              <p className="text-sm text-ink-100 whitespace-pre-wrap bg-ink-10 rounded-md px-3 py-2">
                {comentarioFirmado.trim() ? comentarioFirmado : <span className="text-ink-60">Sin comentario</span>}
              </p>
            </div>
          </div>
        ) : puedeFirmar ? (
          <div className="space-y-3">
            <label className="block text-sm font-medium text-ink-100">
              Tu comentario (opcional)
              <textarea
                value={comentario} maxLength={COMENTARIO_MAX} rows={4} onChange={e => setComentario(e.target.value)}
                className="mt-1 w-full rounded-md border border-brand-20 bg-ink-0 px-3 py-2 text-sm font-normal text-ink-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>
            <p className="text-xs text-ink-60 text-right">{comentario.length} / {COMENTARIO_MAX}</p>
            {error && (
              <div role="alert" className="flex items-start gap-2 px-4 py-2.5 rounded-md border border-error-100 bg-error-10 text-error-150 text-sm">
                <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={2} aria-hidden />
                <span>{error}</span>
              </div>
            )}
            <Button variante="primario" tamano="tactil" onClick={() => { setError(null); setConfirmando(true) }}>
              Firmar mi evaluación
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-ink-60">{motivo}</p>
            <Link href={RAIZ} className={clasesBoton({ variante: 'secundario', tamano: 'tactil' })}>Mis evaluaciones</Link>
          </div>
        )}
      </section>

      {confirmando && (
        <Dialogo
          titulo="¿Firmar tu evaluación?" confirmar="Sí, firmar" cargando={trabajando}
          onConfirmar={confirmarFirma} onVolver={() => setConfirmando(false)}
        >
          <p>Al firmar, tu autoevaluación y la de tu líder quedan fijas.</p>
        </Dialogo>
      )}
    </div>
  )
}
