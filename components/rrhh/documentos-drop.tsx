'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CircleCheck, Download, FileText, Info, Trash2, TriangleAlert, Upload, X,
} from 'lucide-react'
import {
  MAX_BYTES, TIPOS_DOCUMENTO, TIPOS_PERMITIDOS, estadoVencimiento, motivoSubidaBloqueada,
  textoVencimiento, validarDocumento,
} from '@/lib/rrhh/documentos'
import type { Documento } from '@/lib/rrhh/documentos-server'
import {
  crearUrlSubida, eliminarDocumento, obtenerUrlDescarga, registrarDocumento,
} from '@/lib/rrhh/documentos-actions'
import { Button } from '@/components/ui/button'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

const COLOR_ESTADO: Record<string, string> = {
  vencido: 'bg-error-10 text-error-150',
  por_vencer_30: 'bg-warning-10 text-warning-150',
  por_vencer_60: 'bg-info-10 text-info-150',
  por_vencer_90: 'bg-info-10 text-info-150',
  vigente: 'bg-success-10 text-success-150',
  no_vence: 'bg-ink-10 text-ink-40',
}

interface Props {
  employeeId: string
  documentos: Documento[]
  /** Fecha de referencia, calculada en el servidor: el cliente no decide qué día es hoy. */
  hoy: string
  puedeEditar: boolean
  puedeEliminar: boolean
  /** Vista de varias empresas a la vez: ahí no se sabe a cuál pertenece el documento. */
  consolidado: boolean
}

export function DocumentosDrop({ employeeId, documentos, hoy, puedeEditar, puedeEliminar, consolidado }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [tipo, setTipo] = useState('otro')
  const [vencimiento, setVencimiento] = useState('')
  const entrada = useRef<HTMLInputElement>(null)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Al desmontar no queda un temporizador vivo tocando el estado de un componente que ya no existe.
  useEffect(() => () => { if (temporizador.current) clearTimeout(temporizador.current) }, [])

  function mostrar(msg: string, ok = true) {
    // El temporizador de un aviso anterior no puede borrar el nuevo: sin esto, un éxito seguido
    // de un error en menos de 5 s hacía desaparecer el error antes de poder leerlo.
    if (temporizador.current) clearTimeout(temporizador.current)
    temporizador.current = null
    setAviso({ msg, ok })
    // Solo el éxito se borra solo. Un error se queda hasta que se cierre: antes desaparecía a los
    // 5 s y quien subía el archivo no alcanzaba a leer por qué falló.
    if (ok) temporizador.current = setTimeout(() => setAviso(null), 5000)
  }

  async function subir(archivo: File) {
    // Se valida también acá, aunque el servidor lo repita: es lo que permite dar el error al
    // instante en vez de después de subir 10 MB. La validación que MANDA es la del servidor.
    const valido = validarDocumento(archivo.name, archivo.type, archivo.size)
    if (!valido.ok) { mostrar(valido.error, false); return }

    setSubiendo(true)
    try {
      const preparado = await crearUrlSubida(employeeId, archivo.name, archivo.type, archivo.size)
      if (!preparado.ok) { mostrar(preparado.error, false); return }

      // El archivo va del navegador AL BUCKET, sin pasar por el servidor de Next.
      const respuesta = await fetch(preparado.url, {
        method: 'PUT',
        body: archivo,
        headers: { 'content-type': archivo.type },
      })
      if (!respuesta.ok) {
        mostrar(`No se pudo subir el archivo (${respuesta.status})`, false)
        return
      }

      const registrado = await registrarDocumento(employeeId, {
        storagePath: preparado.path,
        nombreOriginal: archivo.name,
        tipoMime: archivo.type,
        bytes: archivo.size,
        tipo,
        fechaVencimiento: vencimiento || null,
      })
      if (!registrado.ok) { mostrar(registrado.error, false); return }

      mostrar(`${archivo.name} agregado`)
      setVencimiento('')
      router.refresh()
    } finally {
      setSubiendo(false)
      if (entrada.current) entrada.current.value = ''
    }
  }

  async function abrir(documentoId: string) {
    const r = await obtenerUrlDescarga(employeeId, documentoId)
    if (!r.ok) { mostrar(r.error, false); return }
    window.open(r.url, '_blank', 'noopener,noreferrer')
  }

  function borrar(d: Documento) {
    if (!confirm(`¿Eliminar "${d.nombre_original}"? No se puede deshacer.`)) return
    startTransition(async () => {
      const r = await eliminarDocumento(employeeId, d.id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar('Documento eliminado')
      router.refresh()
    })
  }

  const motivo = motivoSubidaBloqueada({ puedeEditar, consolidado })

  return (
    <div className="space-y-4">
      {motivo && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-sm text-sm border bg-info-10 text-info-150 border-info-150/25"
          role="note">
          <Info className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
          {motivo}
        </div>
      )}

      {aviso && (
        <div className={`flex items-center gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25' : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role={aviso.ok ? 'status' : 'alert'}>
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}
          <span className="flex-1">{aviso.msg}</span>
          {!aviso.ok && (
            <button onClick={() => setAviso(null)} className="shrink-0 hover:opacity-70 transition-opacity"
              aria-label="Cerrar">
              <X className="w-4 h-4" strokeWidth={2} aria-hidden />
            </button>
          )}
        </div>
      )}

      {puedeEditar && (
        <div className={`bg-page border border-brand-10 rounded-md p-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto] items-end ${
          consolidado ? 'opacity-60' : ''
        }`}>
          <label className="block">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-brand-60 block mb-1">Tipo</span>
            <select className={`${INP} w-full`} value={tipo} onChange={e => setTipo(e.target.value)}>
              {TIPOS_DOCUMENTO.map(t => <option key={t.valor} value={t.valor}>{t.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-brand-60 block mb-1">
              Vence (opcional)
            </span>
            <input type="date" className={`${INP} w-full`} value={vencimiento}
              onChange={e => setVencimiento(e.target.value)} />
          </label>
          <Button
            onClick={() => entrada.current?.click()}
            disabled={subiendo || isPending || consolidado}
          >
            <Upload className="w-4 h-4" strokeWidth={2.5} aria-hidden />
            {subiendo ? 'Subiendo…' : 'Subir archivo'}
          </Button>
          <input
            ref={entrada}
            type="file"
            className="hidden"
            accept={TIPOS_PERMITIDOS.join(',')}
            onChange={e => { const f = e.target.files?.[0]; if (f) void subir(f) }}
          />
          <p className="sm:col-span-3 text-[10px] text-ink-40">
            PDF o imagen, hasta {Math.round(MAX_BYTES / 1024 / 1024)} MB.
          </p>
        </div>
      )}

      {documentos.length === 0 ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-8 text-center">
          <FileText className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-60">Sin documentos en el expediente.</p>
        </div>
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {documentos.map(d => {
            const estado = estadoVencimiento(d.fecha_vencimiento, hoy)
            const etiqueta = TIPOS_DOCUMENTO.find(t => t.valor === d.tipo)?.label ?? d.tipo
            return (
              <li key={d.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <FileText className="w-4 h-4 text-brand-60 shrink-0" strokeWidth={2} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-ink-100 truncate">{d.nombre_original}</span>
                  <span className="block text-xs text-ink-60">
                    {etiqueta}
                    {d.fecha_emision && ` · Emitido ${d.fecha_emision}`}
                  </span>
                </span>
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${COLOR_ESTADO[estado]}`}>
                  {textoVencimiento(d.fecha_vencimiento, hoy)}
                </span>
                <button onClick={() => void abrir(d.id)}
                  className="text-ink-40 hover:text-brand-100 transition-colors shrink-0"
                  aria-label={`Abrir ${d.nombre_original}`}>
                  <Download className="w-4 h-4" strokeWidth={2} aria-hidden />
                </button>
                {puedeEliminar && (
                  <button onClick={() => borrar(d)} disabled={isPending}
                    className="text-ink-40 hover:text-error-150 transition-colors shrink-0"
                    aria-label={`Eliminar ${d.nombre_original}`}>
                    <Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
