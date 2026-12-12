'use client'
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CircleCheck, ClipboardCheck, TriangleAlert } from 'lucide-react'
import { Button, clasesBoton } from '@/components/ui/button'
import { abrirCiclo, cerrarCiclo, crearCiclo, sincronizarAsignaciones } from '@/lib/rrhh/evaluaciones/ciclos-actions'
import type { CicloResumen } from '@/lib/rrhh/evaluaciones/ciclos-server'

/**
 * Los ciclos de evaluación 360, para quien administra. Crear deja el ciclo en borrador; «Abrir» congela
 * el banco de preguntas y genera las asignaciones; «Actualizar asignaciones» suma a quien entró
 * después; «Cerrar» no se deshace. Abrir y cerrar piden confirmación. Los errores del servidor
 * (ya hay un ciclo abierto, falta un tipo de pregunta, consolidado) se muestran tal cual. Un ciclo
 * cerrado enlaza a sus «Resultados» de liderazgo (también en el consolidado).
 */

const INP = 'px-2.5 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand'
const ERROR_INESPERADO = 'No se pudo completar la acción. Inténtalo de nuevo en un momento.'
const ESTADO: Record<CicloResumen['estado'], { label: string; clases: string }> = {
  borrador: { label: 'Borrador', clases: 'bg-brand-10 text-brand-100' },
  abierto: { label: 'Abierto', clases: 'bg-success-10 text-success-200' },
  cerrado: { label: 'Cerrado', clases: 'bg-ink-10 text-ink-60' },
}
type Resultado = { ok: true; aviso?: string } | { ok: false; error: string }

const fecha = (iso: string) => iso.split('-').reverse().join('/')

export function CiclosView({
  ciclos, empresas, consolidado = false,
}: {
  ciclos: CicloResumen[]
  empresas: { id: string; nombre: string }[]
  /** El ámbito es el consolidado: se crea en varias empresas, pero abrir y cerrar piden una sola. */
  consolidado?: boolean
}) {
  const nombreEmpresa = new Map(empresas.map(e => [e.id, e.nombre]))
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [nombre, setNombre] = useState('')
  const [inicio, setInicio] = useState('')
  const [cierre, setCierre] = useState('')
  const [elegidas, setElegidas] = useState<string[]>(empresas.length === 1 ? [empresas[0]!.id] : [])

  function correr(accion: () => Promise<Resultado>, exito: string, alTerminar?: () => void) {
    if (isPending) return
    setAviso(null)
    startTransition(async () => {
      let r: Resultado
      try { r = await accion() } catch { r = { ok: false, error: ERROR_INESPERADO } }
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: r.aviso ?? exito, ok: true })
      alTerminar?.()
      router.refresh()
    })
  }

  function crear() {
    if (elegidas.length === 0) { setAviso({ msg: 'Elige al menos una empresa', ok: false }); return }
    correr(
      () => crearCiclo({ nombre, inicio, cierre, empresaIds: elegidas }),
      'Ciclo creado en borrador',
      () => { setNombre(''); setInicio(''); setCierre('') },
    )
  }

  return (
    <section aria-label="Ciclos de evaluación" className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <ClipboardCheck className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Ciclos
        </h2>
        <p className="text-xs text-ink-60 mt-0.5 max-w-2xl">
          Un ciclo nace en borrador. Al abrirlo se copian las preguntas activas del banco y se asigna quién evalúa a quién.
          Solo puede haber un ciclo abierto por empresa.
        </p>
      </div>

      {aviso && (
        <div role={aviso.ok ? 'status' : 'alert'} className={`flex items-center gap-2 px-4 py-2.5 text-sm border-b ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`}>
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}
          {aviso.msg}
        </div>
      )}

      {ciclos.length === 0 && <p className="px-4 py-6 text-sm text-ink-60">Aún no hay ciclos. Crea el primero abajo.</p>}

      <ul className="divide-y divide-brand-10">
        {ciclos.map(c => {
          const e = ESTADO[c.estado]
          const a = c.asignaciones
          return (
            <li key={c.id} aria-label={c.nombre} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-ink-100 flex flex-wrap items-center gap-2">
                  {c.nombre}
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${e.clases}`}>{e.label}</span>
                </p>
                <p className="text-xs text-ink-60 mt-0.5">
                  {consolidado && nombreEmpresa.get(c.empresaId) && <>{nombreEmpresa.get(c.empresaId)} · </>}
                  {fecha(c.inicio)} al {fecha(c.cierre)}
                </p>
                {c.estado !== 'borrador' && (
                  <p className="text-xs text-ink-60 mt-0.5">
                    {a.auto} autoevaluaciones · {a.lider} al líder · {a.equipo} al equipo · {a.enviadas} enviadas (auto y equipo)
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 shrink-0">
                {c.estado === 'cerrado' && (
                  <Link href={`/portales/rrhh/evaluaciones/${c.id}/resultados`}
                        className={clasesBoton({ variante: 'secundario', tamano: 'sm' })}>
                    Resultados<span className="sr-only"> de {c.nombre}</span>
                  </Link>
                )}
                {consolidado && c.estado !== 'cerrado' && (
                  <p className="text-xs text-ink-60 max-w-48">Elige una empresa para abrir o cerrar este ciclo</p>
                )}
                {!consolidado && c.estado === 'borrador' && (
                  <Button tamano="sm" disabled={isPending} onClick={() => {
                    if (!window.confirm(`¿Abrir «${c.nombre}»? Se congelan las preguntas del banco y se generan las evaluaciones de cada persona.`)) return
                    correr(() => abrirCiclo(c.id), 'Ciclo abierto')
                  }}>Abrir ciclo</Button>
                )}
                {!consolidado && c.estado === 'abierto' && (
                  <>
                    <Button variante="secundario" tamano="sm" disabled={isPending}
                            onClick={() => correr(async () => {
                              const r = await sincronizarAsignaciones(c.id)
                              return r.ok ? { ok: true, aviso: `Asignaciones actualizadas: ${r.nuevas} nuevas` } : r
                            }, 'Asignaciones actualizadas')}>Actualizar asignaciones</Button>
                    <Button variante="destructivo" tamano="sm" disabled={isPending} onClick={() => {
                      if (!window.confirm(`¿Cerrar «${c.nombre}»? Ya no se podrá responder y no se puede deshacer.`)) return
                      correr(() => cerrarCiclo(c.id), 'Ciclo cerrado')
                    }}>Cerrar ciclo</Button>
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <form
        aria-label="Nuevo ciclo"
        className="px-4 py-3 border-t border-brand-10 space-y-3"
        onSubmit={ev => { ev.preventDefault(); crear() }}
      >
        <h3 className="text-sm text-ink-100 font-medium">Nuevo ciclo</h3>
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-xs text-ink-60 space-y-1 block">
            <span>Nombre del ciclo</span>
            <input aria-label="Nombre del ciclo" className={`${INP} w-64`} value={nombre} maxLength={120}
                   onChange={ev => setNombre(ev.target.value)} />
          </label>
          <label className="text-xs text-ink-60 space-y-1 block">
            <span>Inicio</span>
            <input type="date" className={INP} value={inicio} onChange={ev => setInicio(ev.target.value)} />
          </label>
          <label className="text-xs text-ink-60 space-y-1 block">
            <span>Cierre</span>
            <input type="date" className={INP} value={cierre} onChange={ev => setCierre(ev.target.value)} />
          </label>
        </div>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="text-xs text-ink-60 mb-1">Empresas</legend>
          {empresas.map(emp => (
            <label key={emp.id} className="flex items-center gap-1.5 text-sm text-ink-100">
              <input type="checkbox" checked={elegidas.includes(emp.id)}
                     onChange={ev => setElegidas(prev => ev.target.checked ? [...prev, emp.id] : prev.filter(x => x !== emp.id))} />
              {emp.nombre}
            </label>
          ))}
        </fieldset>
        <Button type="submit" tamano="sm" cargando={isPending}>Crear ciclo</Button>
      </form>
    </section>
  )
}
