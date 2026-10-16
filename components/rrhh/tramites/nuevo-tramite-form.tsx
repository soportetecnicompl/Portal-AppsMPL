'use client'
import { useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { AlertTriangle } from 'lucide-react'
import { TIPOS_PERMITIDOS, validarDocumento } from '@/lib/rrhh/documentos'
import {
  MAX_ASUNTO, MAX_DESCRIPCION, MAX_DESTINATARIO, TIPO_TRAMITE_META, type TipoPermisoEspecial, type TipoTramite,
} from '@/lib/rrhh/tramites/tipos'
import { crearTramite, crearUrlAdjuntoTramite } from '@/lib/rrhh/tramites/tramites-actions'
import { Button } from '@/components/ui/button'

const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'
const ETIQUETA = 'block text-xs text-ink-60 mb-1'
const UNIDAD = { dias_habiles: 'días hábiles', dias_calendario: 'días calendario' } as const
const MAX_DETALLE = 1000
const FALLO = 'No se pudo enviar el trámite. Inténtalo de nuevo en un momento.'

type Adjunto = { storagePath: string; nombreOriginal: string; tipoMime: string; bytes: number }

/**
 * El alta de un trámite. Las reglas las vuelve a aplicar el servidor (`crearTramite`); acá solo se
 * eligen los campos de cada tipo. El permiso especial aparece solo si RRHH cargó alguna política.
 * El adjunto va del navegador AL BUCKET con la URL firmada que da el servidor (`crearUrlAdjuntoTramite`),
 * y recién después se crea el trámite con ese path.
 *
 * Un error deja todo lo escrito en su lugar: se muestra tal cual lo manda el servidor (ya en español).
 * El `ref` cubre el doble envío que llega antes de que `isPending` deshabilite el botón.
 */
export function NuevoTramiteForm({ permisos, hoy, onListo, onCancelar }: {
  permisos: TipoPermisoEspecial[]
  /** El día de Honduras ('AAAA-MM-DD'), para que el permiso no empiece en el pasado. */
  hoy: string
  onListo: (aviso: string | null) => void
  onCancelar: () => void
}) {
  const id = useId()
  const tipos: TipoTramite[] = ['constancia_sin_sueldo', 'constancia_con_sueldo', 'libre',
    ...(permisos.length > 0 ? ['permiso_especial' as const] : [])]
  const [tipo, setTipo] = useState<TipoTramite>('constancia_sin_sueldo')
  const [destinatario, setDestinatario] = useState('')
  const [asunto, setAsunto] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [permiso, setPermiso] = useState(permisos[0]?.clave ?? '')
  const [desde, setDesde] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const enCurso = useRef(false)
  const elegido = permisos.find(p => p.clave === permiso)

  async function subirAdjunto(f: File): Promise<{ ok: true; adjunto: Adjunto } | { ok: false; error: string }> {
    const v = validarDocumento(f.name, f.type, f.size)
    if (!v.ok) return v
    const u = await crearUrlAdjuntoTramite(f.name, f.type, f.size)
    if (!u.ok) return u
    const put = await fetch(u.url, { method: 'PUT', body: f, headers: { 'content-type': f.type } })
    if (!put.ok) return { ok: false, error: `No se pudo subir el archivo (${put.status}). Inténtalo de nuevo.` }
    return { ok: true, adjunto: { storagePath: u.path, nombreOriginal: f.name, tipoMime: f.type, bytes: f.size } }
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (enCurso.current) return
    enCurso.current = true
    setError(null)
    startTransition(async () => {
      try {
        let adjunto: Adjunto | null = null
        if (tipo === 'libre' && archivo) {
          const s = await subirAdjunto(archivo)
          if (!s.ok) { setError(s.error); return }
          adjunto = s.adjunto
        }
        const entrada = tipo === 'libre' ? { tipo, asunto, descripcion }
          : tipo === 'permiso_especial' ? { tipo, permiso, desde, descripcion }
            : { tipo, destinatario, descripcion }
        const r = await crearTramite(entrada, adjunto)
        if (!r.ok) { setError(r.error); return }
        onListo(r.aviso ?? null)
      } catch {
        setError(FALLO)
      } finally {
        enCurso.current = false
      }
    })
  }

  return (
    <form aria-label="Nuevo trámite" onSubmit={enviar} noValidate
          className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
      <fieldset disabled={isPending}>
        <legend className="text-sm font-medium text-ink-100 mb-2">¿Qué necesitas?</legend>
        <div className="space-y-1">
          {tipos.map(t => (
            <label key={t} className="flex items-start gap-2 py-1.5 text-sm cursor-pointer">
              <input type="radio" name={`${id}-tipo`} value={t} checked={tipo === t} onChange={() => setTipo(t)} className="mt-1 shrink-0" />
              <span className="min-w-0">
                <span className="text-ink-100">{TIPO_TRAMITE_META[t].label}</span>{' '}
                <span className="block text-xs text-ink-60">{TIPO_TRAMITE_META[t].descripcion}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {tipo === 'libre' && (
        <>
          <div>
            <label htmlFor={`${id}-asunto`} className={ETIQUETA}>Asunto</label>
            <input id={`${id}-asunto`} className={INP} value={asunto} maxLength={MAX_ASUNTO}
                   onChange={e => setAsunto(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`${id}-descripcion`} className={ETIQUETA}>Descripción</label>
            <textarea id={`${id}-descripcion`} className={`${INP} min-h-24`} value={descripcion} maxLength={MAX_DESCRIPCION}
                      onChange={e => setDescripcion(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`${id}-adjunto`} className={ETIQUETA}>Adjunto (opcional, un PDF o una imagen, hasta 10 MB)</label>
            <input id={`${id}-adjunto`} type="file" accept={TIPOS_PERMITIDOS.join(',')} className="block w-full text-sm text-ink-60"
                   onChange={e => setArchivo(e.target.files?.[0] ?? null)} />
          </div>
        </>
      )}

      {tipo === 'permiso_especial' && (
        <>
          <div>
            <label htmlFor={`${id}-permiso`} className={ETIQUETA}>Tipo de permiso</label>
            <select id={`${id}-permiso`} className={INP} value={permiso} onChange={e => setPermiso(e.target.value)}>
              {permisos.map(p => <option key={p.clave} value={p.clave}>{p.etiqueta}</option>)}
            </select>
          </div>
          {elegido && <p className="text-xs text-ink-60">{elegido.etiqueta}: {elegido.dias} {UNIDAD[elegido.unidad]}</p>}
          <div>
            <label htmlFor={`${id}-desde`} className={ETIQUETA}>¿Desde qué día?</label>
            <input id={`${id}-desde`} type="date" className={INP} value={desde} min={hoy} onChange={e => setDesde(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`${id}-detalle-permiso`} className={ETIQUETA}>Algo que RRHH deba saber (opcional)</label>
            <textarea id={`${id}-detalle-permiso`} className={INP} value={descripcion} maxLength={MAX_DETALLE}
                      onChange={e => setDescripcion(e.target.value)} />
          </div>
        </>
      )}

      {(tipo === 'constancia_sin_sueldo' || tipo === 'constancia_con_sueldo') && (
        <>
          {tipo === 'constancia_con_sueldo' && (
            <p className="flex items-start gap-2 text-xs text-warning-150 bg-warning-150/10 rounded-sm p-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
              <span>Esta carta incluye tu sueldo. Entrégala solo a quien necesite conocerlo.</span>
            </p>
          )}
          <div>
            <label htmlFor={`${id}-destinatario`} className={ETIQUETA}>¿Para quién es? (opcional)</label>
            <input id={`${id}-destinatario`} className={INP} value={destinatario} maxLength={MAX_DESTINATARIO}
                   placeholder="A quien corresponda" onChange={e => setDestinatario(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`${id}-detalle`} className={ETIQUETA}>Algo que RRHH deba saber (opcional)</label>
            <textarea id={`${id}-detalle`} className={INP} value={descripcion} maxLength={MAX_DETALLE}
                      onChange={e => setDescripcion(e.target.value)} />
          </div>
        </>
      )}

      <div aria-live="assertive">
        {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variante="secundario" onClick={onCancelar} disabled={isPending}>Volver</Button>
        <Button type="submit" cargando={isPending} disabled={isPending}>Enviar a RRHH</Button>
      </div>
    </form>
  )
}
