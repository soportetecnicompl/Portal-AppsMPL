'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Info, Loader2, TriangleAlert, Upload } from 'lucide-react'
import { TIPOS_DOCUMENTO, TIPOS_PERMITIDOS, motivoSubidaBloqueada } from '@/lib/rrhh/documentos'
import { crearUrlSubida, registrarDocumento } from '@/lib/rrhh/documentos-actions'
import type { TareaResuelta } from '@/lib/rrhh/procesos'

interface Props {
  tarea: Pick<TareaResuelta, 'id' | 'titulo' | 'tipoDocumento' | 'estado'>
  employeeId: string
  puedeEditar: boolean
  /** Vista de varias empresas a la vez: ahí no se sabe a cuál pertenece el documento. */
  consolidado: boolean
}

/**
 * El control de una tarea de clase `subida`: se cierra subiendo el documento, no con una casilla.
 *
 * Reutiliza el flujo de tres pasos de `DocumentosDrop` (URL firmada, PUT directo al bucket,
 * registrar). La validación del archivo la hace el servidor en `crearUrlSubida` y
 * `registrarDocumento`; acá no se repite. El `tipo` que se manda es informativo: el servidor toma
 * el de la tarea.
 */
export function TareaSubida({ tarea, employeeId, puedeEditar, consolidado }: Props) {
  const router = useRouter()
  const entrada = useRef<HTMLInputElement>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)

  const etiqueta = TIPOS_DOCUMENTO.find(t => t.valor === tarea.tipoDocumento)?.label ?? tarea.tipoDocumento
  const motivo = motivoSubidaBloqueada({ puedeEditar, consolidado })

  async function subir(archivo: File) {
    setSubiendo(true)
    setAviso(null)
    const fallar = (msg: string) => setAviso({ msg, ok: false })
    try {
      const preparado = await crearUrlSubida(employeeId, archivo.name, archivo.type, archivo.size)
      if (!preparado.ok) return fallar(preparado.error)

      const respuesta = await fetch(preparado.url, {
        method: 'PUT',
        body: archivo,
        headers: { 'content-type': archivo.type },
      })
      if (!respuesta.ok) return fallar(`No se pudo subir el archivo (${respuesta.status})`)

      const registrado = await registrarDocumento(employeeId, {
        storagePath: preparado.path,
        nombreOriginal: archivo.name,
        tipoMime: archivo.type,
        bytes: archivo.size,
        tipo: tarea.tipoDocumento,
        procesoTareaId: tarea.id,
      })
      if (!registrado.ok) return fallar(registrado.error)

      setAviso({ msg: `${archivo.name} subido`, ok: true })
      router.refresh()
    } catch {
      fallar(`No se pudo subir ${archivo.name}. Revisa tu conexión e intenta de nuevo.`)
    } finally {
      setSubiendo(false)
    }
  }

  if (tarea.estado === 'completada') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-success-150 mt-1">
        <CircleCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
        Documento subido: {etiqueta}
      </p>
    )
  }

  return (
    <div className="mt-1.5 space-y-1.5">
      <p className="text-xs text-ink-60">
        Documento pedido: <strong className="text-ink-100">{etiqueta}</strong>
      </p>

      {motivo && (
        <p className="flex items-center gap-1.5 text-xs text-info-150" role="note">
          <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {motivo}
        </p>
      )}

      {(puedeEditar || consolidado) && (
        <>
          <button type="button"
            disabled={consolidado || subiendo}
            onClick={() => entrada.current?.click()}
            className="min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 text-brand-100 hover:bg-brand-10 text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed">
            {subiendo
              ? <><Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2} aria-hidden />Subiendo…</>
              : <><Upload className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />Subir documento</>}
          </button>
          <input ref={entrada} type="file" className="hidden" tabIndex={-1}
            accept={TIPOS_PERMITIDOS.join(',')}
            onChange={e => {
              const archivo = e.target.files?.[0]
              // Sin esto, elegir de nuevo el mismo archivo no dispara change.
              e.target.value = ''
              if (archivo) void subir(archivo)
            }} />
        </>
      )}

      {aviso && (
        <p className={`flex items-center gap-1.5 text-xs ${aviso.ok ? 'text-success-150' : 'text-error-150'}`}
          role={aviso.ok ? 'status' : 'alert'}>
          {aviso.ok ? <CircleCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />}
          {aviso.msg}
        </p>
      )}
    </div>
  )
}
