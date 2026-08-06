'use client'

import { useRef, useState } from 'react'
import { Upload, FileText, Trash2, Download, CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import {
  firmarSubidaAction,
  registrarAdjuntoAction,
  eliminarAdjuntoAction,
  eliminarObjetoSubidoAction,
  urlDescargaAction,
} from '@/lib/reclamos/actions'
import { getSupabaseBrowser } from '@/lib/supabase/client'
import { validarArchivo, validarLote, decidirAccionAlQuitar, haySubidaEnCurso, MAX_ARCHIVOS, TIPOS_PERMITIDOS } from '@/lib/reclamos/adjuntos'
import type { AdjuntoPendiente } from '@/lib/reclamos/schemas'
import type { ReclamoAdjunto } from '@/lib/reclamos/types'

type EstadoFila = 'subiendo' | 'listo' | 'error'

interface Fila {
  key: string
  id?: string // en reclamo_adjuntos, cuando ya está registrada (modo inmediato)
  path?: string // ruta en el bucket: se usa mientras sube y, en modo diferido, también una vez lista sin registrar
  nombre: string
  tipo: string
  bytes: number
  estado: EstadoFila
  error?: string
}

function pesoLegible(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

interface Props {
  reclamoId: string
  iniciales?: ReclamoAdjunto[]
  /**
   * Modo diferido: el reclamo todavía no existe (paso 2 del wizard, con un id
   * generado en el cliente). Los archivos sí se suben al bucket como
   * siempre, pero NO se registran en reclamo_adjuntos (la fila padre en
   * reclamos no existe todavía y la FK lo rechazaría). El componente reporta
   * los metadatos de lo ya subido por onAdjuntosPendientesCambio para que el
   * padre los mande a crearReclamoGM, que los registra a todos justo después
   * de crear el reclamo.
   */
  registroDiferido?: boolean
  /**
   * `subiendo` es true si hay al menos una fila todavía en curso. El wizard
   * lo usa para bloquear "Continuar" mientras haya subidas pendientes: de lo
   * contrario podría avanzar con un archivo que termina de subirse después
   * del snapshot que se manda a crearReclamoGM, y ese archivo se perdería
   * (queda en el bucket pero nunca se registra).
   */
  onCambio?: (cantidad: number, subiendo: boolean) => void
  onAdjuntosPendientesCambio?: (adjuntos: AdjuntoPendiente[]) => void
}

export function AdjuntosDrop({ reclamoId, iniciales = [], registroDiferido = false, onCambio, onAdjuntosPendientesCambio }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const [error, setError] = useState('')
  const [filas, setFilas] = useState<Fila[]>(
    iniciales.map(a => ({
      key: a.id,
      id: a.id,
      nombre: a.nombre_original,
      tipo: a.tipo_mime,
      bytes: a.tamano_bytes,
      estado: 'listo' as EstadoFila,
    })),
  )
  // Filas cuya subida está en curso y que el usuario ya pidió quitar: cuando
  // la promesa de subida resuelva, no debe registrarse ni quedar en el
  // bucket. Es un ref (no estado) porque solo lo lee código async, nunca el
  // render.
  const canceladas = useRef<Set<string>>(new Set())

  function avisar(siguientes: Fila[]) {
    const listas = siguientes.filter(f => f.estado === 'listo')
    onCambio?.(listas.length, haySubidaEnCurso(siguientes))
    if (registroDiferido) {
      onAdjuntosPendientesCambio?.(
        listas
          .filter(f => f.path)
          .map(f => ({ path: f.path as string, nombre: f.nombre, tipo_mime: f.tipo, tamano_bytes: f.bytes })),
      )
    }
  }

  async function subirUno(file: File) {
    const key = `${file.name}-${file.size}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    // Avisar también al agregar (no solo al terminar): con un solo archivo
    // subiendo, si no se avisa aquí, `hayAdjuntosSubiendo` del wizard queda en
    // false durante toda la subida y "Continuar" quedaría habilitado.
    setFilas(prev => {
      const sig = [...prev, { key, nombre: file.name, tipo: file.type, bytes: file.size, estado: 'subiendo' as EstadoFila }]
      avisar(sig)
      return sig
    })

    const marcar = (cambio: Partial<Fila>) =>
      setFilas(prev => {
        const sig = prev.map(f => (f.key === key ? { ...f, ...cambio } : f))
        avisar(sig)
        return sig
      })

    const firma = await firmarSubidaAction(reclamoId, file.name, file.type, file.size)
    if (canceladas.current.delete(key)) return // se quitó mientras se firmaba: nada que limpiar todavía
    if (!firma.ok) { marcar({ estado: 'error', error: firma.error }); return }

    const { error: eSubida } = await getSupabaseBrowser()
      .storage.from('reclamos-adjuntos')
      .uploadToSignedUrl(firma.path, firma.token, file)
    if (canceladas.current.delete(key)) {
      // El bucket es privado y sin políticas para la clave anónima: la
      // limpieza tiene que pasar por la server action, no por el cliente.
      if (!eSubida) void eliminarObjetoSubidoAction(firma.path)
      return
    }
    if (eSubida) { marcar({ estado: 'error', error: eSubida.message }); return }

    if (registroDiferido) {
      marcar({ estado: 'listo', path: firma.path })
      return
    }

    const reg = await registrarAdjuntoAction(reclamoId, firma.path, file.name, file.type, file.size)
    if (canceladas.current.delete(key)) {
      if (reg.ok) void eliminarAdjuntoAction(reg.adjunto.id)
      else void eliminarObjetoSubidoAction(firma.path)
      return
    }
    if (!reg.ok) {
      void eliminarObjetoSubidoAction(firma.path)
      marcar({ estado: 'error', error: reg.error })
      return
    }
    marcar({ estado: 'listo', id: reg.adjunto.id })
  }

  async function agregar(files: FileList | null) {
    setError('')
    if (!files || files.length === 0) return

    const listos = filas.filter(f => f.estado !== 'error').length
    const lote = validarLote(listos, files.length)
    if (!lote.ok) { setError(lote.error); return }

    for (const file of Array.from(files)) {
      const v = validarArchivo(file.name, file.type, file.size)
      if (!v.ok) { setError(v.error); continue }
      await subirUno(file)
    }
  }

  async function quitar(fila: Fila) {
    const accion = decidirAccionAlQuitar(fila)

    if (accion === 'cancelar_subida') {
      canceladas.current.add(fila.key)
      setFilas(prev => { const sig = prev.filter(f => f.key !== fila.key); avisar(sig); return sig })
      return
    }
    if (accion === 'eliminar_registrado' && fila.id) {
      const res = await eliminarAdjuntoAction(fila.id)
      if (!res.ok) { setError(res.error); return }
    } else if (accion === 'eliminar_no_registrado' && fila.path) {
      const res = await eliminarObjetoSubidoAction(fila.path)
      if (!res.ok) { setError(res.error); return }
    }
    setFilas(prev => { const sig = prev.filter(f => f.key !== fila.key); avisar(sig); return sig })
  }

  async function descargar(fila: Fila) {
    if (!fila.id) return
    const res = await urlDescargaAction(fila.id)
    if (!res.ok) { setError(res.error); return }
    window.open(res.url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={e => { e.preventDefault(); setArrastrando(true) }}
        onDragLeave={() => setArrastrando(false)}
        onDrop={e => { e.preventDefault(); setArrastrando(false); void agregar(e.dataTransfer.files) }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click() }}
        className={`border border-dashed rounded-md px-4 py-6 text-center cursor-pointer transition-colors ${
          arrastrando ? 'border-brand bg-brand-10/40' : 'border-brand-30 bg-ink-0 hover:border-brand'
        }`}
      >
        <Upload className="w-6 h-6 text-brand-30 mx-auto mb-2" strokeWidth={1.75} aria-hidden />
        <p className="text-sm text-brand-100 font-medium">Arrastra los documentos aquí o haz clic para elegirlos</p>
        <p className="text-[11px] text-ink-40 mt-1">PDF o imágenes · hasta {MAX_ARCHIVOS} archivos · máximo 10 MB cada uno</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={TIPOS_PERMITIDOS.join(',')}
          className="hidden"
          onChange={e => { void agregar(e.target.files); e.target.value = '' }}
        />
      </div>

      {error && (
        <p className="inline-flex items-center gap-1.5 text-xs text-error-150 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2">
          <XCircle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden /> {error}
        </p>
      )}

      {filas.length > 0 && (
        <ul className="border border-brand-10 rounded-md bg-ink-0 overflow-hidden">
          {filas.map(f => (
            <li key={f.key} className="flex items-center gap-3 px-3 py-2 border-b border-brand-10/50 last:border-0">
              <FileText className="w-4 h-4 text-brand-30 flex-shrink-0" strokeWidth={1.75} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-brand-100 truncate">{f.nombre}</span>
                <span className="block text-[11px] text-ink-40">
                  {pesoLegible(f.bytes)}
                  {f.estado === 'error' && f.error ? ` · ${f.error}` : ''}
                </span>
              </span>
              {f.estado === 'subiendo' && <Loader2 className="w-4 h-4 text-brand animate-spin flex-shrink-0" strokeWidth={2} aria-hidden />}
              {f.estado === 'listo' && <CheckCircle2 className="w-4 h-4 text-success-150 flex-shrink-0" strokeWidth={2} aria-hidden />}
              {f.estado === 'error' && <XCircle className="w-4 h-4 text-error-150 flex-shrink-0" strokeWidth={2} aria-hidden />}
              {f.estado === 'listo' && f.id && (
                <button onClick={() => void descargar(f)} title="Descargar" className="text-ink-40 hover:text-brand-100 transition-colors flex-shrink-0">
                  <Download className="w-4 h-4" strokeWidth={2} aria-hidden />
                </button>
              )}
              <button onClick={() => void quitar(f)} title="Quitar" className="text-ink-40 hover:text-error-150 transition-colors flex-shrink-0">
                <Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
