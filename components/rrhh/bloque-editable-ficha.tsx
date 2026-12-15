'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Un bloque del expediente que se puede leer y, si el permiso alcanza, editar.
 *
 * ── Por qué existe ──
 * El expediente era de SÓLO LECTURA para todo el mundo. `guardarDatosPersonales` existía en el
 * servidor y ninguna pantalla la llamaba, así que ni el colaborador podía corregir su dirección ni
 * RRHH tampoco desde el portal. En la reunión del 3 de septiembre se mostró como si funcionara.
 *
 * ── Un componente, dos permisos distintos ──
 * Identidad y Contacto son el mismo gesto sobre columnas distintas, y lo único que cambia entre
 * ellos es quién puede guardar y a qué acción escriben. Las dos cosas entran por props, así que no
 * hay dos copias de este formulario que puedan divergir.
 *
 * ── El permiso REAL vive en el servidor ──
 * `puedeEditar` acá sólo decide si se dibuja el lápiz. Quien decide si la escritura ocurre es la
 * server action, que vuelve a resolver permiso, alcance y titularidad. Una server action es un
 * endpoint HTTP: esconder el botón no protege nada por sí solo.
 */

export interface CampoFicha {
  clave: string
  etiqueta: string
  valor: string
  /** 'select' necesita `opciones`; 'date' pinta un selector de fecha. */
  tipo?: 'text' | 'date' | 'select'
  opciones?: { valor: string; label: string }[]
  /** Una línea debajo del campo. Para decir el formato esperado, no para repetir la etiqueta. */
  ayuda?: string
}

export function BloqueEditableFicha({
  titulo, Icon, campos, puedeEditar, nota, onGuardar,
}: {
  titulo: string
  Icon: LucideIcon
  campos: CampoFicha[]
  puedeEditar: boolean
  /** Qué decir debajo del bloque cuando NO se puede editar. Explica por qué, no que no se puede. */
  nota?: string
  onGuardar: (datos: Record<string, string>) => Promise<{ error: string } | { ok: true }>
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [editando, setEditando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [valores, setValores] = useState<Record<string, string>>({})

  function abrir() {
    setValores(Object.fromEntries(campos.map(c => [c.clave, c.valor])))
    setError(null)
    setEditando(true)
  }

  function guardar() {
    setError(null)
    startTransition(async () => {
      const r = await onGuardar(valores)
      if ('error' in r) { setError(r.error); return }
      setEditando(false)
      router.refresh()
    })
  }

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md shadow-2 p-4">
      <header className="flex items-baseline justify-between gap-2 mb-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-100 flex items-center gap-1.5">
          <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {titulo}
        </h2>
        {puedeEditar && !editando && (
          <button type="button" onClick={abrir}
                  className="min-h-11 md:min-h-0 px-2 -mr-2 text-sm md:text-xs font-medium text-brand-100 hover:text-brand-hover inline-flex items-center gap-1">
            <Pencil className="w-3 h-3" strokeWidth={2} aria-hidden /> Editar
          </button>
        )}
      </header>

      {!editando ? (
        <>
          <dl>
            {campos.map(c => (
              <div key={c.clave}
                   className="flex justify-between gap-4 py-1 border-b border-brand-10/60 last:border-0">
                <dt className="text-xs text-ink-60 shrink-0">{c.etiqueta}</dt>
                <dd className="text-sm text-ink-100 text-right min-w-0 break-words">
                  {etiquetaDe(c) || '—'}
                </dd>
              </div>
            ))}
          </dl>
          {nota && !puedeEditar && (
            <p className="text-[10px] text-ink-40 mt-2 leading-snug">{nota}</p>
          )}
        </>
      ) : (
        <div className="space-y-2.5">
          {campos.map(c => (
            <label key={c.clave} className="block">
              <span className="block text-xs text-ink-60 mb-1">{c.etiqueta}</span>
              {c.tipo === 'select' ? (
                <select
                  value={valores[c.clave] ?? ''}
                  onChange={e => setValores(v => ({ ...v, [c.clave]: e.target.value }))}
                  className="w-full min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 bg-page text-base md:text-sm text-ink-100 outline-none focus:border-brand"
                >
                  <option value="">Sin especificar</option>
                  {(c.opciones ?? []).map(o => (
                    <option key={o.valor} value={o.valor}>{o.label}</option>
                  ))}
                </select>
              ) : (
                <input
                  type={c.tipo === 'date' ? 'date' : 'text'}
                  value={valores[c.clave] ?? ''}
                  onChange={e => setValores(v => ({ ...v, [c.clave]: e.target.value }))}
                  className="w-full min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 bg-page text-base md:text-sm text-ink-100 outline-none focus:border-brand"
                />
              )}
              {c.ayuda && <span className="block text-[10px] text-ink-40 mt-0.5">{c.ayuda}</span>}
            </label>
          ))}

          {error && (
            <p className="text-xs text-error-150 leading-relaxed" role="alert">{error}</p>
          )}

          <div className="flex items-center gap-2 pt-0.5">
            <Button tamano="tactil" onClick={guardar} disabled={isPending}>
              {isPending ? 'Guardando…' : 'Guardar'}
            </Button>
            <button type="button" onClick={() => { setEditando(false); setError(null) }}
                    className="min-h-11 md:min-h-0 px-3 py-1.5 rounded-sm text-sm md:text-xs font-medium text-ink-60 hover:text-ink-100">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

/** Un select guarda el código ('F', 'union_libre') y la ficha tiene que leerse en palabras. */
function etiquetaDe(c: CampoFicha): string {
  if (c.tipo !== 'select') return c.valor
  return c.opciones?.find(o => o.valor === c.valor)?.label ?? c.valor
}
