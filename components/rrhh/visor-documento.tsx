'use client'
import { useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, FileText, Loader2, TriangleAlert, X } from 'lucide-react'
import { obtenerUrlDescarga } from '@/lib/rrhh/documentos-actions'
import { vistaPreviaDe } from '@/lib/rrhh/documentos-cola'
import { Button, clasesBoton } from '@/components/ui/button'

interface Props {
  employeeId: string
  documento: { id: string; nombre_original: string; tipo_mime: string }
  onCerrar: () => void
}

/**
 * Visor de un documento del expediente, en un diálogo modal.
 *
 * ── Por qué el PDF se baja como blob ──
 * La URL firmada del bucket vive en otro origen y manda `content-disposition: attachment` en
 * algunos casos, y la CSP del portal sólo deja iframes de `'self'` y `blob:`. Bajar el PDF con
 * `fetch` y mostrarlo desde un `blob:` evita ambos problemas. El blob se libera al cerrar.
 *
 * Si algo falla (URL, descarga) no se deja un recuadro vacío: se dice qué pasó y se ofrece abrir
 * el archivo en otra pestaña, que no depende de nada de lo anterior.
 */
export function VisorDocumento({ employeeId, documento, onCerrar }: Props) {
  const vista = vistaPreviaDe(documento.tipo_mime)
  const [url, setUrl] = useState<string | null>(null)
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cerrar = useRef<HTMLButtonElement>(null)

  // El foco arranca dentro del diálogo (una sola vez: si `onCerrar` cambia no se vuelve a robar).
  useEffect(() => { cerrar.current?.focus() }, [])

  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      if (e.key === 'Escape') onCerrar()
    }
    document.addEventListener('keydown', alTeclear)
    return () => document.removeEventListener('keydown', alTeclear)
  }, [onCerrar])

  useEffect(() => {
    let cancelado = false
    let creado: string | null = null

    async function cargar() {
      const r = await obtenerUrlDescarga(employeeId, documento.id)
      if (cancelado) return
      if (!r.ok) { setError(r.error); return }
      setUrl(r.url)
      if (vista !== 'pdf') return

      try {
        const respuesta = await fetch(r.url)
        if (!respuesta.ok) throw new Error(String(respuesta.status))
        const blob = await respuesta.blob()
        if (cancelado) return
        creado = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
        setBlobUrl(creado)
      } catch {
        if (!cancelado) setError('No se pudo cargar el PDF.')
      }
    }
    void cargar()

    return () => {
      cancelado = true
      if (creado) URL.revokeObjectURL(creado)
    }
  }, [employeeId, documento.id, vista])

  const cargando = !error && vista !== 'ninguna' && (vista === 'pdf' ? !blobUrl : !url)

  return (
    <div className="fixed inset-0 bg-black-100/40 flex items-center justify-center p-4 z-50"
      role="dialog" aria-modal="true" aria-label={documento.nombre_original}>
      <div className="bg-ink-0 rounded-md shadow-12 w-full max-w-4xl h-[90vh] flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-brand-10">
          <FileText className="w-4 h-4 text-brand-60 shrink-0" strokeWidth={2} aria-hidden />
          <h3 className="flex-1 min-w-0 truncate text-sm font-semibold text-brand-100">
            {documento.nombre_original}
          </h3>
          <button ref={cerrar} onClick={onCerrar} aria-label="Cerrar"
            className="shrink-0 min-h-11 min-w-11 md:min-h-0 md:min-w-0 flex items-center justify-center rounded-sm text-ink-60 hover:text-ink-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
            <X className="w-5 h-5" strokeWidth={2} aria-hidden />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex items-center justify-center bg-page overflow-auto">
          {error ? (
            <div className="p-6 text-center space-y-3" role="alert">
              <TriangleAlert className="w-6 h-6 text-error-150 mx-auto" strokeWidth={1.5} aria-hidden />
              <p className="text-sm text-error-150">{error}</p>
              {url && (
                <a href={url} target="_blank" rel="noopener noreferrer"
                  className={clasesBoton({ variante: 'secundario', tamano: 'tactil' })}>
                  <ExternalLink className="w-4 h-4" strokeWidth={2} aria-hidden />
                  Abrir en pestaña nueva
                </a>
              )}
            </div>
          ) : vista === 'ninguna' ? (
            <div className="p-6 text-center space-y-3">
              <FileText className="w-6 h-6 text-ink-40 mx-auto" strokeWidth={1.5} aria-hidden />
              <p className="text-sm text-ink-60">Este tipo de archivo no tiene vista previa.</p>
              <Button variante="primario" tamano="tactil" disabled={!url}
                onClick={() => { if (url) window.open(url, '_blank', 'noopener,noreferrer') }}>
                <Download className="w-4 h-4" strokeWidth={2} aria-hidden />
                Descargar
              </Button>
            </div>
          ) : cargando ? (
            <Loader2 className="w-6 h-6 text-brand-60 animate-spin" strokeWidth={2} aria-label="Cargando" />
          ) : vista === 'imagen' ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada temporal: next/image no aplica.
            <img src={url!} alt={documento.nombre_original} className="max-w-full max-h-full object-contain" />
          ) : (
            <iframe src={blobUrl!} title={documento.nombre_original} className="w-full h-full border-0" />
          )}
        </div>
      </div>
    </div>
  )
}
