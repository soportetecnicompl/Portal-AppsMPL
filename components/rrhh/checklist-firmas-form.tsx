'use client'
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { actualizarTareaFirma, crearTareaFirma } from '@/lib/rrhh/checklist-firmas-actions'
import {
  MAX_TITULO, validarTareaFirma,
  type NombreDelCatalogo, type TareaFirmaChecklist, type TextoDelCatalogo, type TipoProcesoChecklist,
} from '@/lib/rrhh/checklist-firmas'

const CLASE_CAMPO =
  'mt-1 w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 font-normal outline-none focus:border-brand disabled:opacity-60'
const CLASE_ETIQUETA = 'block text-xs font-semibold text-brand-60'

export const SIN_CONEXION = 'No se pudo completar la acción. Revisa tu conexión e inténtalo de nuevo.'
export const DOCUMENTO_PERDIDO = 'Este documento ya no existe en el catálogo'

/** «Reglamento» o «Finiquito (Falta en: AISA, Ventas)». */
export function etiquetaDocumento(n: NombreDelCatalogo): string {
  return n.faltaEn.length > 0 ? `${n.nombre} (Falta en: ${n.faltaEn.join(', ')})` : n.nombre
}

/** «Acta de entrega» o «Carta (Falta en: AISA, Ventas)». */
export function etiquetaTexto(t: TextoDelCatalogo): string {
  return t.faltaEn.length > 0 ? `${t.titulo} (Falta en: ${t.faltaEn.join(', ')})` : t.titulo
}

/** Valor del selector: `pdf:<nombre>` o `texto:<codigo>`; vacío si el documento ya no está en su catálogo. */
function valorInicial(tarea: TareaFirmaChecklist | null, catalogo: NombreDelCatalogo[], textos: TextoDelCatalogo[]): string {
  if (!tarea) return ''
  if (tarea.plantillaTipo === 'texto') {
    return textos.some(t => t.codigo === tarea.plantillaCodigo) ? `texto:${tarea.plantillaCodigo}` : ''
  }
  return catalogo.some(n => n.nombre === tarea.plantillaNombre) ? `pdf:${tarea.plantillaNombre}` : ''
}

/**
 * Alta y edición de una tarea de firma. Al editar, el proceso es de solo lectura (la acción lo ignora:
 * la clave y el proceso no cambian). Si el documento guardado ya no está en el catálogo, el selector
 * empieza vacío y no se puede guardar hasta elegir otro: el servidor revalida contra el catálogo activo.
 */
export function FormularioTareaFirma({ tarea, catalogo, textos, onCerrar, onGuardada }: {
  tarea: TareaFirmaChecklist | null
  catalogo: NombreDelCatalogo[]
  textos: TextoDelCatalogo[]
  onCerrar: () => void
  onGuardada: () => void
}) {
  const router = useRouter()
  const id = useId()
  const inicial = valorInicial(tarea, catalogo, textos)
  const perdido = tarea !== null && inicial === ''

  const [tipo, setTipo] = useState<TipoProcesoChecklist>(tarea?.tipo ?? 'onboarding')
  const [carril, setCarril] = useState<'rrhh' | 'it'>(tarea?.carril ?? 'rrhh')
  const [titulo, setTitulo] = useState(tarea?.titulo ?? '')
  const [descripcion, setDescripcion] = useState(tarea?.descripcion ?? '')
  const [orden, setOrden] = useState(String(tarea?.orden ?? 0))
  const [obligatoria, setObligatoria] = useState(tarea?.obligatoria ?? true)
  const [bloqueaCierre, setBloqueaCierre] = useState(tarea?.bloqueaCierre ?? false)
  const [documento, setDocumento] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function guardar() {
    if (guardando) return
    setError(null)
    if (!documento) {
      setError('Elige el documento (plantilla de firma) que se va a firmar.')
      return
    }
    const esTexto = documento.startsWith('texto:')
    const entrada = {
      tipo, carril, titulo, descripcion, orden: Number(orden), obligatoria, bloqueaCierre,
      plantillaTipo: esTexto ? 'texto' as const : 'pdf' as const,
      plantillaNombre: esTexto ? '' : documento.slice('pdf:'.length),
      plantillaCodigo: esTexto ? documento.slice('texto:'.length) : '',
    }
    const v = validarTareaFirma(entrada)
    if (!v.ok) { setError(v.error); return }

    setGuardando(true)
    try {
      const r = tarea ? await actualizarTareaFirma(tarea.id, entrada) : await crearTareaFirma(entrada)
      if (!r.ok) { setError(r.error); return }
      onGuardada()
      router.refresh()
      onCerrar()
    } catch {
      setError(SIN_CONEXION)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form aria-label={tarea ? `Editar ${tarea.titulo}` : 'Nueva tarea de firma'}
      onSubmit={e => { e.preventDefault(); void guardar() }}
      className="bg-ink-0 border border-brand-20 rounded-md p-4 space-y-3">
      <h3 className="text-sm font-semibold text-brand-100">{tarea ? 'Editar tarea' : 'Nueva tarea de firma'}</h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-tipo`} className={CLASE_ETIQUETA}>Proceso</label>
          <select id={`${id}-tipo`} value={tipo} disabled={guardando || tarea !== null}
            onChange={e => setTipo(e.target.value as TipoProcesoChecklist)} className={CLASE_CAMPO}>
            <option value="onboarding">Onboarding</option>
            <option value="offboarding">Offboarding</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-carril`} className={CLASE_ETIQUETA}>Carril</label>
          <select id={`${id}-carril`} value={carril} disabled={guardando}
            onChange={e => setCarril(e.target.value as 'rrhh' | 'it')} className={CLASE_CAMPO}>
            <option value="rrhh">RRHH</option>
            <option value="it">IT</option>
          </select>
        </div>
      </div>

      <div>
        <label htmlFor={`${id}-titulo`} className={CLASE_ETIQUETA}>Título</label>
        <input id={`${id}-titulo`} type="text" value={titulo} maxLength={MAX_TITULO} disabled={guardando}
          onChange={e => setTitulo(e.target.value)} className={CLASE_CAMPO} />
      </div>

      <div>
        <label htmlFor={`${id}-descripcion`} className={CLASE_ETIQUETA}>Descripción</label>
        <textarea id={`${id}-descripcion`} value={descripcion} rows={2} disabled={guardando}
          onChange={e => setDescripcion(e.target.value)} className={CLASE_CAMPO} />
      </div>

      <div>
        <label htmlFor={`${id}-documento`} className={CLASE_ETIQUETA}>Documento</label>
        <select id={`${id}-documento`} value={documento} disabled={guardando}
          onChange={e => setDocumento(e.target.value)} className={CLASE_CAMPO}>
          <option value="">Elige un documento</option>
          <optgroup label="PDF subidos">
            {catalogo.map(n => (
              <option key={n.nombre} value={`pdf:${n.nombre}`}>{etiquetaDocumento(n)}</option>
            ))}
          </optgroup>
          <optgroup label="Textos redactados">
            {textos.map(t => (
              <option key={t.codigo} value={`texto:${t.codigo}`}>{etiquetaTexto(t)}</option>
            ))}
          </optgroup>
        </select>
        {perdido && (
          <p className="mt-1 text-xs text-error-150 flex items-start gap-1.5">
            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            {DOCUMENTO_PERDIDO} («{tarea.plantillaTipo === 'texto' ? tarea.plantillaCodigo : tarea.plantillaNombre}»). Elige otro para poder guardar.
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3 items-end">
        <div>
          <label htmlFor={`${id}-orden`} className={CLASE_ETIQUETA}>Orden</label>
          <input id={`${id}-orden`} type="number" min={0} step={1} value={orden} disabled={guardando}
            onChange={e => setOrden(e.target.value)} className={CLASE_CAMPO} />
        </div>
        <div className="flex items-center gap-2 pb-2">
          <input id={`${id}-obligatoria`} type="checkbox" checked={obligatoria} disabled={guardando}
            onChange={e => setObligatoria(e.target.checked)} />
          <label htmlFor={`${id}-obligatoria`} className="text-sm text-ink-100">Obligatoria</label>
        </div>
        <div className="flex items-center gap-2 pb-2">
          <input id={`${id}-bloquea`} type="checkbox" checked={bloqueaCierre} disabled={guardando}
            onChange={e => setBloqueaCierre(e.target.checked)} />
          <label htmlFor={`${id}-bloquea`} className="text-sm text-ink-100">Bloquea el cierre</label>
        </div>
      </div>

      {error && (
        <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3" role="alert">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" cargando={guardando}>Guardar</Button>
        <Button variante="secundario" disabled={guardando} onClick={onCerrar}>Cancelar</Button>
      </div>
    </form>
  )
}
