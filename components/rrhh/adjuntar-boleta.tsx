'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Paperclip, Upload } from 'lucide-react'
import { validarDocumento } from '@/lib/rrhh/documentos'
import { adjuntarBoleta, crearUrlSubidaBoleta } from '@/lib/rrhh/boleta-actions'

/**
 * Adjuntar la boleta escaneada a una incapacidad ya registrada.
 *
 * ── Por qué es un botón por fila y no un campo del formulario ──
 * Porque así es como pasa. La persona avisa el lunes que está incapacitada —desde el teléfono, sin
 * la boleta encima— y el papel escaneado llega dos días después. Un campo dentro del formulario de
 * reporte obligaba a tener las dos cosas al mismo tiempo, y quien no las tenía se quedaba sin
 * adjuntar nunca.
 *
 * ── El archivo no pasa por el servidor ──
 * Va directo del navegador al bucket con una URL firmada que el servidor prepara; recién después
 * se registra la fila. Es el mismo flujo del resto de los documentos del expediente, con las
 * mismas dos comprobaciones del lado del servidor — que el path sea de esa persona y que el objeto
 * real coincida con lo declarado.
 *
 * La validación de acá NO es la que manda: sirve para avisar al instante en vez de después de
 * subir 10 MB. La que decide es la del servidor.
 */
export function AdjuntarBoleta({ incapacidadId, yaTiene }: {
  incapacidadId: string
  /** Ya hay una boleta. Cambia la etiqueta: para RRHH esto es reemplazar, no adjuntar. */
  yaTiene: boolean
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const entrada = useRef<HTMLInputElement>(null)

  async function elegido(archivo: File) {
    setError(null)

    const valido = validarDocumento(archivo.name, archivo.type, archivo.size)
    if (!valido.ok) { setError(valido.error); return }

    setSubiendo(true)
    try {
      const preparado = await crearUrlSubidaBoleta(
        incapacidadId, archivo.name, archivo.type, archivo.size)
      if (!preparado.ok) { setError(preparado.error); return }

      const respuesta = await fetch(preparado.url, {
        method: 'PUT', body: archivo, headers: { 'content-type': archivo.type },
      })
      if (!respuesta.ok) { setError(`No se pudo subir la boleta (${respuesta.status})`); return }

      startTransition(async () => {
        const r = await adjuntarBoleta(incapacidadId, {
          storagePath: preparado.path,
          nombreOriginal: archivo.name,
          tipoMime: archivo.type,
          bytes: archivo.size,
        })
        if (!r.ok) { setError(r.error); return }
        if (entrada.current) entrada.current.value = ''
        router.refresh()
      })
    } finally {
      setSubiendo(false)
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <input ref={entrada} type="file" accept=".pdf,image/*" className="sr-only"
             id={`boleta-${incapacidadId}`}
             onChange={e => { const f = e.target.files?.[0]; if (f) void elegido(f) }} />
      <label htmlFor={`boleta-${incapacidadId}`}
             className={`text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-brand hover:text-ink-100 transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
               subiendo || isPending ? 'opacity-50 pointer-events-none' : ''
             }`}>
        {yaTiene
          ? <Upload className="w-3 h-3" strokeWidth={2} aria-hidden />
          : <Paperclip className="w-3 h-3" strokeWidth={2} aria-hidden />}
        {subiendo ? 'Subiendo…' : isPending ? 'Guardando…' : yaTiene ? 'Reemplazar boleta' : 'Adjuntar boleta'}
      </label>
      {error && <span className="text-xs text-error-150 basis-full leading-relaxed">{error}</span>}
    </span>
  )
}
