'use client'
import { useId, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, FileText, TriangleAlert } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { plantillaSchema } from '@/lib/rrhh/tramites/esquemas'
import { DATOS_DE_EJEMPLO, fechaLarga, MARCADORES_CONSTANCIA, resolverConstancia } from '@/lib/rrhh/tramites/marcadores'
import {
  MAX_CUERPO_PLANTILLA, MAX_NOMBRE_PLANTILLA, MODELOS_CONSTANCIA, TIPO_TRAMITE_META, type ModeloConstancia,
} from '@/lib/rrhh/tramites/tipos'
import type { PlantillaConstancia } from '@/lib/rrhh/tramites/plantillas-server'
import { activarPlantillaConstancia, crearPlantillaConstancia } from '@/lib/rrhh/tramites/admin-actions'
import { Button } from '@/components/ui/button'

const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'
const TEXTO = 'whitespace-pre-wrap break-words text-sm text-ink-100 bg-page border border-brand-10 rounded-sm p-3 font-sans'
const FALLO = 'No se pudo completar la acción. Inténtalo de nuevo en un momento.'

/** El día en letras de un instante, en la hora de Honduras. */
const diaDe = (instante: string) => fechaLarga(fechaEnHonduras(new Date(instante)))

/**
 * Las plantillas de las dos constancias, en Catálogos. Solo la ve quien resuelve trámites (la página
 * no la renderiza para nadie más, y las acciones lo vuelven a exigir).
 *
 * El texto legal lo pega RRHH (el portal no lo redacta). Una plantilla no se edita: cada cambio es una
 * versión nueva, que nace inactiva y se activa aparte; la anterior queda en la lista, porque es lo que
 * dicen haber usado las constancias ya emitidas. El texto es TEXTO: se muestra tal cual (React lo
 * escapa) con `pre-wrap`, nunca como HTML. La vista previa usa datos de ejemplo, nunca los de una
 * persona; el sueldo, ni de ejemplo es un número.
 *
 * El aviso de éxito vive acá arriba y no en el formulario: sobrevive al `router.refresh()`.
 */
export function PlantillasConstanciaView({ plantillas }: { plantillas: PlantillaConstancia[] }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  // Cubre el doble clic que llega antes de que `isPending` deshabilite los botones.
  const enCurso = useRef(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // La versión cuya activación se está confirmando: activar cambia las constancias de TODAS las empresas.
  const [confirmando, setConfirmando] = useState<string | null>(null)

  function activar(p: PlantillaConstancia) {
    if (enCurso.current) return
    enCurso.current = true
    setConfirmando(null)
    setAviso(null)
    setError(null)
    startTransition(async () => {
      try {
        const r = await activarPlantillaConstancia(p.id)
        if (!r.ok) { setError(r.error); return }
        setAviso(r.yaEstabaActiva
          ? `«${p.nombre}» ya era la activa: no cambió nada.`
          : `«${p.nombre}» quedó activa: las constancias nuevas de «${TIPO_TRAMITE_META[p.modelo].label}» la usan.`)
        router.refresh()
      } catch {
        setError(FALLO)
      } finally {
        enCurso.current = false
      }
    })
  }

  return (
    <section aria-label="Plantillas de constancia" className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <FileText className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Plantillas de constancia
        </h2>
        <p className="text-xs text-ink-60 mt-0.5 max-w-2xl">
          El texto de cada constancia, con marcadores en lugar de los datos de la persona. Una plantilla
          no se edita: guardas una versión nueva y la activas. Las constancias ya emitidas conservan el
          texto con que salieron.
        </p>
      </div>

      {/* Región viva persistente (una sola): así el lector anuncia el aviso cuando aparece. */}
      <div role="status">
        {aviso && (
          <p className="flex items-center gap-2 px-4 py-2.5 text-sm border-b bg-success-10 text-success-200 border-success-150/25">
            <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
            {aviso}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="flex items-center gap-2 px-4 py-2.5 text-sm border-b bg-error-10 text-error-150 border-error-150/25">
          <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
          {error}
        </p>
      )}

      {MODELOS_CONSTANCIA.map(mod => {
        const versiones = plantillas.filter(p => p.modelo === mod)
        const label = TIPO_TRAMITE_META[mod].label
        return (
          <section key={mod} aria-label={label} className="px-4 py-3 border-b border-brand-10 space-y-2">
            <h3 className="text-sm font-medium text-ink-100">{label}</h3>
            {!versiones.some(p => p.activa) && (
              <p className="text-xs text-warning-150 flex items-center gap-1.5">
                <TriangleAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
                Sin versión activa: esta constancia no se puede emitir todavía.
              </p>
            )}
            {versiones.length > 0 && (
              <ul className="divide-y divide-brand-10">
                {versiones.map(p => (
                  <li key={p.id} aria-label={p.nombre} className="py-2 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 text-xs text-ink-60">
                        <span className="text-sm text-ink-100 break-words">{p.nombre}</span>{' '}
                        <span className={p.activa ? 'text-success-150 font-medium' : 'text-ink-40'}>
                          {p.activa ? 'Activa' : 'Inactiva'}
                        </span>
                        <span className="block">Creada por {p.creada_por_email || 'alguien de RRHH'} el {diaDe(p.created_at)}</span>
                      </div>
                      {!p.activa && confirmando !== p.id && (
                        <Button tamano="sm" variante="terciario" disabled={isPending}
                                aria-label={`Activar esta versión: ${p.nombre}`}
                                onClick={() => { setAviso(null); setError(null); setConfirmando(p.id) }}>
                          Activar esta versión
                        </Button>
                      )}
                    </div>
                    {!p.activa && confirmando === p.id && (
                      <div className="bg-warning-10 border border-warning-150/25 rounded-sm p-3 space-y-2">
                        <p className="text-xs text-ink-100">
                          «{p.nombre}» se usará en las constancias nuevas de TODAS las empresas. La versión
                          activa de ahora queda guardada, inactiva.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button tamano="sm" cargando={isPending} disabled={isPending}
                                  aria-label={`Confirmar activación de ${p.nombre}`} onClick={() => activar(p)}>
                            Confirmar activación
                          </Button>
                          <Button tamano="sm" variante="terciario" disabled={isPending} onClick={() => setConfirmando(null)}>
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    )}
                    <details className="text-xs">
                      <summary className="cursor-pointer text-brand-60 font-semibold">Ver el texto y la vista previa</summary>
                      <div className="grid gap-2 mt-2 lg:grid-cols-2">
                        <div>
                          <p className="text-ink-60 mb-1">Texto guardado</p>
                          <pre className={TEXTO}>{p.cuerpo}</pre>
                        </div>
                        <VistaPrevia cuerpo={p.cuerpo} modelo={p.modelo} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}

      <details className="mx-4 my-3 bg-page border border-brand-10 rounded-sm">
        <summary className="px-3 py-2 text-xs font-semibold text-brand-60 cursor-pointer">Marcadores disponibles</summary>
        <ul className="px-3 pb-3 grid gap-1 sm:grid-cols-2">
          {MARCADORES_CONSTANCIA.map(mk => (
            <li key={mk.clave} className="text-xs text-ink-60">
              <code className="text-ink-100">{`{{${mk.clave}}}`}</code> — {mk.descripcion}
            </li>
          ))}
        </ul>
      </details>

      <NuevaVersion
        onIntento={() => { setAviso(null); setError(null) }}
        onGuardada={() => { setAviso('Versión guardada: actívala para que las constancias nuevas la usen.'); router.refresh() }}
      />
    </section>
  )
}

function VistaPrevia({ cuerpo, modelo }: { cuerpo: string; modelo: ModeloConstancia }) {
  const previa = resolverConstancia(cuerpo, modelo, DATOS_DE_EJEMPLO)
  return (
    <section aria-label="Vista previa con datos de ejemplo">
      <p className="text-xs text-ink-60 mb-1">
        Vista previa con datos de ejemplo (no son de ninguna persona)
        {modelo === 'constancia_con_sueldo' && '. El sueldo es un ejemplo: al emitir sale del contrato vigente.'}
      </p>
      <pre className={TEXTO}>{previa.cuerpo}</pre>
    </section>
  )
}

function NuevaVersion({ onIntento, onGuardada }: { onIntento: () => void; onGuardada: () => void }) {
  const idModelo = useId()
  const idNombre = useId()
  const idCuerpo = useId()
  const idAviso = useId()
  const [isPending, startTransition] = useTransition()
  const enCurso = useRef(false)
  const [modelo, setModelo] = useState<ModeloConstancia>('constancia_sin_sueldo')
  const [nombre, setNombre] = useState('')
  const [cuerpo, setCuerpo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const desconocidos = resolverConstancia(cuerpo, modelo, DATOS_DE_EJEMPLO).desconocidos

  function guardar() {
    if (enCurso.current) return
    // El mismo esquema y los mismos mensajes que la acción, antes de llamarla.
    const p = plantillaSchema.safeParse({ modelo, nombre, cuerpo })
    if (!p.success) { setError(p.error.issues[0]?.message ?? FALLO); return }
    enCurso.current = true
    setError(null)
    onIntento()
    startTransition(async () => {
      try {
        const r = await crearPlantillaConstancia(p.data)
        if (!r.ok) { setError(r.error); return }
        setNombre('')
        setCuerpo('')
        onGuardada()
      } catch {
        setError(FALLO)
      } finally {
        enCurso.current = false
      }
    })
  }

  return (
    <form aria-label="Nueva versión" className="px-4 py-3 border-t border-brand-10 space-y-2"
          onSubmit={e => { e.preventDefault(); guardar() }}>
      <h3 className="text-sm font-medium text-ink-100">Nueva versión</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={idModelo} className="text-xs text-ink-60">Modelo</label>
          <select id={idModelo} className={INP} value={modelo} onChange={e => setModelo(e.target.value as ModeloConstancia)}>
            {MODELOS_CONSTANCIA.map(mod => <option key={mod} value={mod}>{TIPO_TRAMITE_META[mod].label}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={idNombre} className="text-xs text-ink-60">Nombre de la versión</label>
          <input id={idNombre} className={INP} value={nombre} maxLength={MAX_NOMBRE_PLANTILLA}
                 placeholder="Versión octubre 2026" onChange={e => setNombre(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex justify-between gap-2 text-xs text-ink-60">
          <label htmlFor={idCuerpo}>Texto de la constancia</label>
          <span aria-hidden>{cuerpo.length}/{MAX_CUERPO_PLANTILLA}</span>
        </div>
        <textarea id={idCuerpo} className={`${INP} h-56`} value={cuerpo} maxLength={MAX_CUERPO_PLANTILLA}
                  aria-describedby={desconocidos.length > 0 ? idAviso : undefined}
                  placeholder="Pega aquí el texto aprobado y reemplaza los datos de la persona por {{marcadores}}."
                  onChange={e => setCuerpo(e.target.value)} />
      </div>
      {desconocidos.length > 0 && (
        <p id={idAviso} className="text-xs text-warning-150">
          Estos marcadores no existen en este modelo y no te dejarán guardar: <strong>{desconocidos.join(', ')}</strong>
        </p>
      )}
      {cuerpo.trim() !== '' && <VistaPrevia cuerpo={cuerpo} modelo={modelo} />}
      <Button type="submit" cargando={isPending} disabled={isPending}>Guardar versión</Button>
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
    </form>
  )
}
