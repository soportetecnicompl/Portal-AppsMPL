'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, ListChecks, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  activarPreguntaBanco, activarSeccion, guardarPreguntaBanco, guardarSeccion, moverPreguntaBanco, moverSeccionBanco,
} from '@/lib/rrhh/evaluaciones/banco-actions'
import { validarPregunta, type EntradaPregunta, type TipoRespuesta } from '@/lib/rrhh/evaluaciones/dominio'
import type { PreguntaDelBanco, SeccionDelBanco } from '@/lib/rrhh/evaluaciones/banco-server'

/**
 * El banco de preguntas de las evaluaciones 360, para quien administra (la página no lo renderiza
 * para nadie más, y las acciones lo vuelven a exigir).
 *
 * Una pregunta o sección se desactiva, no se borra: los ciclos ya abiertos guardan su propia copia.
 * Editar una pregunta que un ciclo ya usó crea una versión nueva en el servidor; acá solo se manda
 * la entrada. El formulario valida con `validarPregunta` para dar el mensaje al instante.
 */

const INP = 'px-2.5 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand'
const ERROR_INESPERADO = 'No se pudo completar la acción. Inténtalo de nuevo en un momento.'
const NIVELES_MIN = 2
const NIVELES_MAX = 6
const ETIQUETA_TIPO: Record<TipoRespuesta, string> = {
  niveles: 'Niveles', escala5: 'Escala de 1 a 5', texto: 'Texto libre',
}
type Resultado = { ok: true } | { ok: false; error: string }

export function BancoView({ secciones }: { secciones: SeccionDelBanco[] }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [formNuevo, setFormNuevo] = useState(0)
  const [nombreSeccion, setNombreSeccion] = useState('')
  const [renombrando, setRenombrando] = useState<{ id: string; nombre: string } | null>(null)

  function correr(accion: () => Promise<Resultado>, exito: string, alTerminar?: () => void) {
    if (isPending) return
    setAviso(null)
    startTransition(async () => {
      let r: Resultado
      try { r = await accion() } catch { r = { ok: false, error: ERROR_INESPERADO } }
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: exito, ok: true })
      alTerminar?.()
      router.refresh()
    })
  }

  return (
    <section aria-label="Banco de preguntas" className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <ListChecks className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Banco de preguntas
        </h2>
        <p className="text-xs text-ink-60 mt-0.5 max-w-2xl">
          De aquí salen las preguntas de cada ciclo. Al abrir un ciclo se copian tal como están en ese momento:
          cambiar una pregunta después no altera los ciclos ya abiertos. Las preguntas se desactivan, no se borran.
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

      {secciones.length === 0 && (
        <p className="px-4 py-6 text-sm text-ink-60">Aún no hay secciones. Crea la primera abajo.</p>
      )}

      {secciones.map((s, i) => (
        <div key={s.id} className={`border-b border-brand-10 ${s.activo ? '' : 'opacity-60'}`}>
          <div className="px-4 py-2 bg-page border-b border-brand-10 flex flex-wrap items-center justify-between gap-2">
            {renombrando?.id === s.id ? (
              <form aria-label={`Renombrar sección ${s.nombre}`} className="flex flex-wrap items-center gap-1.5"
                    onSubmit={e => {
                      e.preventDefault()
                      correr(() => guardarSeccion(s.id, { nombre: renombrando.nombre }), 'Sección renombrada', () => setRenombrando(null))
                    }}>
                <input aria-label="Nuevo nombre de la sección" className={`${INP} w-64`} value={renombrando.nombre} maxLength={120}
                       onChange={e => setRenombrando({ id: s.id, nombre: e.target.value })} />
                <Button type="submit" tamano="sm" cargando={isPending}>Guardar</Button>
                <Button variante="terciario" tamano="sm" disabled={isPending} onClick={() => setRenombrando(null)}>Cancelar</Button>
              </form>
            ) : (
              <h3 className="text-sm font-semibold text-brand-100">
                {s.nombre}{!s.activo && <span className="text-xs font-normal text-ink-60"> · Desactivada</span>}
              </h3>
            )}
            <div className="flex gap-1.5">
              <Button variante="secundario" tamano="sm" disabled={isPending}
                      aria-label={`Renombrar sección ${s.nombre}`}
                      onClick={() => setRenombrando({ id: s.id, nombre: s.nombre })}>Renombrar</Button>
              <Button variante="terciario" tamano="sm" disabled={isPending || i === 0}
                      aria-label={`Subir sección ${s.nombre}`}
                      onClick={() => correr(() => moverSeccionBanco(s.id, 'arriba'), 'Sección movida')}>Subir</Button>
              <Button variante="terciario" tamano="sm" disabled={isPending || i === secciones.length - 1}
                      aria-label={`Bajar sección ${s.nombre}`}
                      onClick={() => correr(() => moverSeccionBanco(s.id, 'abajo'), 'Sección movida')}>Bajar</Button>
              <Button variante="terciario" tamano="sm" disabled={isPending}
                      aria-label={`${s.activo ? 'Desactivar' : 'Activar'} sección ${s.nombre}`}
                      onClick={() => correr(() => activarSeccion(s.id, !s.activo), s.activo ? 'Sección desactivada' : 'Sección activada')}>
                {s.activo ? 'Desactivar' : 'Activar'}
              </Button>
            </div>
          </div>

          <ul className="divide-y divide-brand-10">
            {s.preguntas.map((p, j) => (
              <li key={p.id} aria-label={p.texto} className={`px-4 py-3 ${p.activo ? '' : 'opacity-60'}`}>
                {editando === p.id ? (
                  <FormularioPregunta
                    seccionId={s.id} inicial={p} isPending={isPending} onCancelar={() => setEditando(null)}
                    onGuardar={e => correr(() => guardarPreguntaBanco(p.id, e), 'Pregunta guardada', () => setEditando(null))}
                  />
                ) : (
                  <FilaPregunta
                    p={p} isPending={isPending} primera={j === 0} ultima={j === s.preguntas.length - 1}
                    onEditar={() => setEditando(p.id)}
                    onActivar={() => correr(() => activarPreguntaBanco(p.id, !p.activo), p.activo ? 'Pregunta desactivada' : 'Pregunta activada')}
                    onMover={d => correr(() => moverPreguntaBanco(p.id, d), 'Pregunta movida')}
                  />
                )}
              </li>
            ))}
          </ul>

          <div className="px-4 py-3 border-t border-brand-10">
            <h4 className="text-sm text-ink-100 font-medium mb-2">Nueva pregunta</h4>
            <FormularioPregunta
              key={`${s.id}-${formNuevo}`} seccionId={s.id} nombreSeccion={s.nombre} isPending={isPending}
              onGuardar={e => correr(() => guardarPreguntaBanco(null, e), 'Pregunta agregada', () => setFormNuevo(n => n + 1))}
            />
          </div>
        </div>
      ))}

      <form
        aria-label="Nueva sección"
        className="px-4 py-3 flex flex-wrap items-end gap-2"
        onSubmit={e => {
          e.preventDefault()
          correr(() => guardarSeccion(null, { nombre: nombreSeccion }), 'Sección agregada', () => setNombreSeccion(''))
        }}
      >
        <label className="text-xs text-ink-60 space-y-1 block">
          <span>Nombre de la sección</span>
          <input aria-label="Nombre de la sección" className={`${INP} w-64`} value={nombreSeccion} maxLength={120}
                 onChange={e => setNombreSeccion(e.target.value)} required />
        </label>
        <Button type="submit" tamano="sm" cargando={isPending}>Agregar sección</Button>
      </form>
    </section>
  )
}

function FilaPregunta({
  p, isPending, primera, ultima, onEditar, onActivar, onMover,
}: {
  p: PreguntaDelBanco; isPending: boolean; primera: boolean; ultima: boolean
  onEditar: () => void; onActivar: () => void; onMover: (d: 'arriba' | 'abajo') => void
}) {
  const aplica = [p.aplicaAuto && 'Auto', p.aplicaLider && 'Líder', p.aplicaEquipo && 'Equipo'].filter(Boolean) as string[]
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm text-ink-100">{p.texto}</p>
        <p className="text-xs text-ink-60 mt-0.5">
          {ETIQUETA_TIPO[p.tipo]}{p.tipo === 'niveles' && `: ${p.niveles.join(' · ')}`}
          {p.obligatoria ? ' · Obligatoria' : ' · Opcional'}{!p.activo && ' · Desactivada'}
        </p>
        <div className="flex gap-1 mt-1.5">
          {aplica.map(a => (
            <span key={a} className="px-2 py-0.5 rounded-full bg-brand-10 text-brand-100 text-xs font-medium">{a}</span>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 shrink-0">
        <Button variante="terciario" tamano="sm" disabled={isPending || primera} aria-label={`Subir «${p.texto}»`}
                onClick={() => onMover('arriba')}>Subir</Button>
        <Button variante="terciario" tamano="sm" disabled={isPending || ultima} aria-label={`Bajar «${p.texto}»`}
                onClick={() => onMover('abajo')}>Bajar</Button>
        <Button variante="secundario" tamano="sm" disabled={isPending} aria-label={`Editar «${p.texto}»`}
                onClick={onEditar}>Editar</Button>
        <Button variante="terciario" tamano="sm" disabled={isPending}
                aria-label={`${p.activo ? 'Desactivar' : 'Activar'} «${p.texto}»`} onClick={onActivar}>
          {p.activo ? 'Desactivar' : 'Activar'}
        </Button>
      </div>
    </div>
  )
}

function FormularioPregunta({
  seccionId, nombreSeccion, inicial, isPending, onGuardar, onCancelar,
}: {
  seccionId: string
  nombreSeccion?: string
  inicial?: PreguntaDelBanco
  isPending: boolean
  onGuardar: (e: EntradaPregunta) => void
  onCancelar?: () => void
}) {
  const [texto, setTexto] = useState(inicial?.texto ?? '')
  const [textoOtro, setTextoOtro] = useState(inicial?.textoOtro ?? '')
  const [tipo, setTipo] = useState<TipoRespuesta>(inicial?.tipo ?? 'niveles')
  const [niveles, setNiveles] = useState<string[]>(inicial?.niveles.length ? inicial.niveles : ['', ''])
  const [obligatoria, setObligatoria] = useState(inicial?.obligatoria ?? true)
  const [permiteSinInfo, setPermiteSinInfo] = useState(inicial?.permiteSinInfo ?? false)
  const [aplicaAuto, setAplicaAuto] = useState(inicial?.aplicaAuto ?? false)
  const [aplicaLider, setAplicaLider] = useState(inicial?.aplicaLider ?? false)
  const [aplicaEquipo, setAplicaEquipo] = useState(inicial?.aplicaEquipo ?? false)
  const [error, setError] = useState<string | null>(null)

  const nombre = inicial ? `Editar ${inicial.texto}` : `Nueva pregunta en ${nombreSeccion}`
  const CASILLA = 'flex items-center gap-1.5 text-sm text-ink-100'

  return (
    <form
      aria-label={nombre}
      className="space-y-3"
      onSubmit={e => {
        e.preventDefault()
        if (isPending) return
        const r = validarPregunta({
          seccionId, texto, textoOtro, tipo,
          niveles: tipo === 'niveles' ? niveles : [],
          obligatoria,
          // La pregunta de texto nunca lleva «sin información» (el servidor también lo fuerza).
          permiteSinInfo: tipo === 'texto' ? false : permiteSinInfo,
          aplicaAuto, aplicaLider, aplicaEquipo,
        })
        if (!r.ok) { setError(r.error); return }
        setError(null)
        onGuardar(r.valor)
      }}
    >
      <label className="text-xs text-ink-60 space-y-1 block">
        <span>Texto de la pregunta</span>
        <textarea aria-label="Texto de la pregunta" className={`${INP} w-full`} rows={2} value={texto}
                  onChange={e => setTexto(e.target.value)} />
      </label>
      <label className="text-xs text-ink-60 space-y-1 block">
        <span>Redacción alternativa (opcional, para cuando el otro lado responde)</span>
        <textarea aria-label="Redacción alternativa" className={`${INP} w-full`} rows={2} value={textoOtro}
                  onChange={e => setTextoOtro(e.target.value)} />
      </label>
      <label className="text-xs text-ink-60 space-y-1 block sm:w-60">
        <span>Tipo de respuesta</span>
        <select aria-label="Tipo de respuesta" className={`${INP} w-full`} value={tipo}
                onChange={e => setTipo(e.target.value as TipoRespuesta)}>
          {(Object.keys(ETIQUETA_TIPO) as TipoRespuesta[]).map(t => <option key={t} value={t}>{ETIQUETA_TIPO[t]}</option>)}
        </select>
      </label>

      {tipo === 'niveles' && (
        <fieldset className="space-y-1.5">
          <legend className="text-xs text-ink-60">Niveles de respuesta, del más bajo al más alto ({NIVELES_MIN} a {NIVELES_MAX})</legend>
          {niveles.map((n, i) => (
            <div key={i} className="flex gap-1.5 items-center">
              <input aria-label={`Nivel ${i + 1}`} className={`${INP} w-64`} value={n} maxLength={60}
                     onChange={e => setNiveles(prev => prev.map((x, k) => (k === i ? e.target.value : x)))} />
              <Button variante="terciario" tamano="sm" disabled={niveles.length <= NIVELES_MIN}
                      aria-label={`Quitar nivel ${i + 1}`}
                      onClick={() => setNiveles(prev => prev.filter((_, k) => k !== i))}>Quitar</Button>
            </div>
          ))}
          <Button variante="secundario" tamano="sm" disabled={niveles.length >= NIVELES_MAX}
                  aria-label="Agregar nivel" onClick={() => setNiveles(prev => [...prev, ''])}>Agregar nivel</Button>
        </fieldset>
      )}

      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="text-xs text-ink-60 mb-1">Aplica a</legend>
        <label className={CASILLA}><input type="checkbox" checked={aplicaAuto} onChange={e => setAplicaAuto(e.target.checked)} />Auto</label>
        <label className={CASILLA}><input type="checkbox" checked={aplicaLider} onChange={e => setAplicaLider(e.target.checked)} />Líder</label>
        <label className={CASILLA}><input type="checkbox" checked={aplicaEquipo} onChange={e => setAplicaEquipo(e.target.checked)} />Equipo</label>
      </fieldset>

      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <label className={CASILLA}><input type="checkbox" checked={obligatoria} onChange={e => setObligatoria(e.target.checked)} />Obligatoria</label>
        {tipo !== 'texto' && (
          <label className={CASILLA}>
            <input type="checkbox" checked={permiteSinInfo} onChange={e => setPermiteSinInfo(e.target.checked)} />
            Permite sin información
          </label>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}

      <div className="flex gap-1.5">
        <Button type="submit" tamano="sm" cargando={isPending}>{inicial ? 'Guardar' : 'Agregar pregunta'}</Button>
        {onCancelar && <Button variante="terciario" tamano="sm" disabled={isPending} onClick={onCancelar}>Cancelar</Button>}
      </div>
    </form>
  )
}
