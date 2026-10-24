'use client'
import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, ListChecks, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { activarPreguntaPulse, guardarPreguntaPulse } from '@/lib/rrhh/pulse/admin-actions'
import { agruparPorCategoria, categoriasExistentes, unificarCategoria } from '@/lib/rrhh/pulse/categorias'
import {
  ETIQUETA_TIPO, MAX_TEXTO_PREGUNTA, TIPOS_PREGUNTA, type PreguntaPulse, type TipoPregunta,
} from '@/lib/rrhh/pulse/tipos'

/**
 * El catálogo de preguntas del Pulse, en Catálogos. Solo lo ve quien administra el Pulse (la página
 * no lo renderiza para nadie más, y las acciones lo vuelven a exigir).
 *
 * Una pregunta se desactiva, no se borra: las rondas ya hechas guardan su propia copia, y borrar del
 * catálogo no cambiaría nada de lo que ya se preguntó. Al editar se puede cambiar también el tipo
 * (la acción guarda los cuatro campos), y es seguro por la misma razón: la copia de la ronda no cambia.
 */

const INP = 'px-2.5 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand'
type Resultado = { ok: true } | { ok: false; error: string }
interface DatosFormulario { texto: string; tipo: TipoPregunta; categoria: string; orden: number }

export function PreguntasPulseView({ preguntas }: { preguntas: PreguntaPulse[] }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [formularioNuevo, setFormularioNuevo] = useState(0)
  const idGrupos = useId()
  const grupos = agruparPorCategoria(preguntas)

  function correr(accion: () => Promise<Resultado>, exito: string, alTerminar?: () => void) {
    if (isPending) return
    setAviso(null)
    startTransition(async () => {
      const r = await accion()
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: exito, ok: true })
      alTerminar?.()
      router.refresh()
    })
  }

  return (
    <section aria-label="Preguntas de Pulse" className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <ListChecks className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Preguntas de Pulse
        </h2>
        <p className="text-xs text-ink-60 mt-0.5 max-w-2xl">
          El catálogo del que salen las rondas. Una ronda copia sus preguntas al crearse: cambiar una
          aquí no cambia las rondas ya hechas. Las preguntas se desactivan, no se borran, y una
          desactivada no se ofrece al crear una ronda.
        </p>
      </div>

      {aviso && (
        <div role="status" className={`flex items-center gap-2 px-4 py-2.5 text-sm border-b ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`}>
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}
          {aviso.msg}
        </div>
      )}

      {grupos.map((g, i) => (
        <div key={g.categoria} role="group" aria-labelledby={`${idGrupos}-${i}`}
             className="border-b border-brand-10 last:border-b-0">
          <div className="px-4 py-2 bg-page border-b border-brand-10 flex items-baseline justify-between gap-2">
            <h3 id={`${idGrupos}-${i}`}
                className={`text-sm font-semibold ${g.categoria ? 'text-brand-100' : 'text-ink-60'}`}>
              {g.titulo}
            </h3>
            <span className="text-xs text-ink-60">
              {g.preguntas.length} {g.preguntas.length === 1 ? 'pregunta' : 'preguntas'}
            </span>
          </div>
          <ul className="divide-y divide-brand-10">
            {g.preguntas.map(p => (
              <li key={p.id} aria-label={p.texto} className={`px-4 py-3 ${p.activo ? '' : 'opacity-60'}`}>
                {editando === p.id ? (
                  <FormularioPregunta
                    inicial={p}
                    categorias={categoriasExistentes(preguntas.filter(q => q.id !== p.id))}
                    isPending={isPending}
                    onCancelar={() => setEditando(null)}
                    onGuardar={d => correr(() => guardarPreguntaPulse(p.id, d), 'Pregunta guardada', () => setEditando(null))}
                  />
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-ink-100">{p.texto}</p>
                      <p className="text-xs text-ink-60 mt-0.5">
                        {ETIQUETA_TIPO[p.tipo]} · orden {p.orden}{!p.activo && ' · Desactivada'}
                      </p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <Button variante="secundario" tamano="sm" aria-label={`Editar «${p.texto}»`}
                              onClick={() => setEditando(p.id)}>
                        Editar
                      </Button>
                      <Button
                        variante="terciario"
                        tamano="sm"
                        disabled={isPending}
                        aria-label={`${p.activo ? 'Desactivar' : 'Activar'} «${p.texto}»`}
                        onClick={() => correr(
                          () => activarPreguntaPulse(p.id, !p.activo),
                          p.activo ? 'Pregunta desactivada' : 'Pregunta activada',
                        )}
                      >
                        {p.activo ? 'Desactivar' : 'Activar'}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      <div className="px-4 py-3 border-t border-brand-10">
        <h3 className="text-sm text-ink-100 font-medium mb-2">Nueva pregunta</h3>
        <FormularioPregunta
          key={formularioNuevo}
          categorias={categoriasExistentes(preguntas)}
          isPending={isPending}
          onGuardar={d => correr(() => guardarPreguntaPulse(null, d), 'Pregunta agregada', () => setFormularioNuevo(n => n + 1))}
        />
      </div>
    </section>
  )
}

function FormularioPregunta({
  inicial, categorias, isPending, onGuardar, onCancelar,
}: {
  inicial?: PreguntaPulse
  /** Las categorías de las OTRAS preguntas: se sugieren, y lo escrito se ajusta a ellas al guardar. */
  categorias: string[]
  isPending: boolean
  onGuardar: (d: DatosFormulario) => void
  onCancelar?: () => void
}) {
  const [texto, setTexto] = useState(inicial?.texto ?? '')
  const [tipo, setTipo] = useState<TipoPregunta>(inicial?.tipo ?? 'escala')
  const [categoria, setCategoria] = useState(inicial?.categoria ?? '')
  const [orden, setOrden] = useState(String(inicial?.orden ?? 0))
  const idSugerencias = useId()

  return (
    <form
      aria-label={inicial ? `Editar ${inicial.texto}` : 'Nueva pregunta'}
      className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-end"
      onSubmit={e => {
        e.preventDefault()
        if (isPending) return
        onGuardar({ texto, tipo, categoria: unificarCategoria(categoria, categorias), orden: Number(orden) })
      }}
    >
      <label className="text-xs text-ink-60 space-y-1 block">
        <span className="flex justify-between gap-2">
          <span>Texto de la pregunta</span>
          <span aria-hidden>{texto.length}/{MAX_TEXTO_PREGUNTA}</span>
        </span>
        <input aria-label="Texto de la pregunta" className={`${INP} w-full`} value={texto}
               maxLength={MAX_TEXTO_PREGUNTA} onChange={e => setTexto(e.target.value)} required />
      </label>
      <label className="text-xs text-ink-60 space-y-1 block">
        <span>Tipo</span>
        <select aria-label="Tipo" className={`${INP} w-full`} value={tipo}
                onChange={e => setTipo(e.target.value as TipoPregunta)}>
          {TIPOS_PREGUNTA.map(t => <option key={t} value={t}>{ETIQUETA_TIPO[t]}</option>)}
        </select>
      </label>
      <label className="text-xs text-ink-60 space-y-1 block">
        <span>Categoría</span>
        <input aria-label="Categoría" className={`${INP} w-full`} value={categoria} maxLength={60}
               list={idSugerencias} autoComplete="off" onChange={e => setCategoria(e.target.value)} />
        <datalist id={idSugerencias}>
          {categorias.map(c => <option key={c} value={c} />)}
        </datalist>
      </label>
      <label className="text-xs text-ink-60 space-y-1 block">
        <span>Orden</span>
        <input aria-label="Orden" type="number" min={0} max={999} className={`${INP} w-20`} value={orden}
               onChange={e => setOrden(e.target.value)} />
      </label>
      <div className="flex gap-1.5">
        <Button type="submit" tamano="sm" cargando={isPending}>{inicial ? 'Guardar' : 'Agregar pregunta'}</Button>
        {onCancelar && <Button variante="terciario" tamano="sm" disabled={isPending} onClick={onCancelar}>Cancelar</Button>}
      </div>
    </form>
  )
}
