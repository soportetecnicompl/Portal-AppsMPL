'use client'

import { useRef, useState } from 'react'
import { Upload, FileText, Trash2, Download, CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import {
  firmarSubidaAction,
  registrarAdjuntoAction,
  eliminarAdjuntoAction,
  urlDescargaAction,
} from '@/lib/reclamos/actions'
import { getSupabaseBrowser } from '@/lib/supabase/client'
import { validarArchivo, validarLote, MAX_ARCHIVOS, TIPOS_PERMITIDOS } from '@/lib/reclamos/adjuntos'
import type { ReclamoAdjunto } from '@/lib/reclamos/types'

type EstadoFila = 'subiendo' | 'listo' | 'error'

interface Fila {
  key: string
  id?: string
  nombre: string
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
  onCambio?: (cantidad: number) => void
}

export function AdjuntosDrop({ reclamoId, iniciales = [], onCambio }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const [error, setError] = useState('')
  const [filas, setFilas] = useState<Fila[]>(
    iniciales.map(a => ({
      key: a.id,
      id: a.id,
      nombre: a.nombre_original,
      bytes: a.tamano_bytes,
      estado: 'listo' as EstadoFila,
    })),
  )

  function avisarCambio(siguientes: Fila[]) {
    onCambio?.(siguientes.filter(f => f.estado === 'listo').length)
  }

  async function subirUno(file: File) {
    const key = `${file.name}-${file.size}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    setFilas(prev => {
      const sig = [...prev, { key, nombre: file.name, bytes: file.size, estado: 'subiendo' as EstadoFila }]
      return sig
    })

    const marcar = (cambio: Partial<Fila>) =>
      setFilas(prev => {
        const sig = prev.map(f => (f.key === key ? { ...f, ...cambio } : f))
        avisarCambio(sig)
        return sig
      })

    const firma = await firmarSubidaAction(reclamoId, file.name, file.type, file.size)
    if (!firma.ok) { marcar({ estado: 'error', error: firma.error }); return }

    const { error: eSubida } = await getSupabaseBrowser()
      .storage.from('reclamos-adjuntos')
      .uploadToSignedUrl(firma.path, firma.token, file)
    if (eSubida) { marcar({ estado: 'error', error: eSubida.message }); return }

    const reg = await registrarAdjuntoAction(reclamoId, firma.path, file.name, file.type, file.size)
    if (!reg.ok) { marcar({ estado: 'error', error: reg.error }); return }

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
    if (!fila.id) {
      setFilas(prev => { const sig = prev.filter(f => f.key !== fila.key); avisarCambio(sig); return sig })
      return
    }
    const res = await eliminarAdjuntoAction(fila.id)
    if (!res.ok) { setError(res.error); return }
    setFilas(prev => { const sig = prev.filter(f => f.key !== fila.key); avisarCambio(sig); return sig })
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
