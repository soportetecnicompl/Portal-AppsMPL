'use client'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CircleCheck, Download, Eye, FileText, Info, Loader2, Trash2, TriangleAlert, Upload, X,
} from 'lucide-react'
import {
  MAX_BYTES, TIPOS_DOCUMENTO, TIPOS_DOCUMENTO_MANUAL, TIPOS_PERMITIDOS, estadoVencimiento, motivoSubidaBloqueada,
  textoVencimiento,
} from '@/lib/rrhh/documentos'
import type { Documento } from '@/lib/rrhh/documentos-server'
import {
  crearUrlSubida, eliminarDocumento, obtenerUrlDescarga, registrarDocumento,
} from '@/lib/rrhh/documentos-actions'
import { MAX_EN_COLA, clasificarSoltados, mismoArchivo } from '@/lib/rrhh/documentos-cola'
import { Button } from '@/components/ui/button'
import { VisorDocumento } from '@/components/rrhh/visor-documento'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

// Botón de icono de una fila: 44 px de toque en móvil, compacto desde md.
const ICONO = 'min-h-11 min-w-11 md:min-h-0 md:min-w-0 flex items-center justify-center text-ink-40 transition-colors shrink-0'

const COLOR_ESTADO: Record<string, string> = {
  vencido: 'bg-error-10 text-error-150',
  por_vencer_30: 'bg-warning-10 text-warning-150',
  por_vencer_60: 'bg-info-10 text-info-150',
  por_vencer_90: 'bg-info-10 text-info-150',
  vigente: 'bg-success-10 text-success-150',
  no_vence: 'bg-ink-10 text-ink-40',
}

/** Un archivo esperando confirmación de tipo y vencimiento antes de subirse. */
interface ItemCola {
  id: string
  archivo: File
  tipo: string
  vencimiento: string
  estado: 'listo' | 'subiendo' | 'error'
  error?: string
}

function tamanoLegible(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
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
  const [cola, setColaEstado] = useState<ItemCola[]>([])
  // La cola vigente, siempre al día: `subirTodos` es asíncrono y dura varias filas, y lo que vio al
  // hacer clic (la `cola` del render) queda viejo si el usuario edita, sube o quita una fila mientras tanto.
  const colaRef = useRef<ItemCola[]>([])
  const setCola = useCallback((f: (previa: ItemCola[]) => ItemCola[]) => {
    colaRef.current = f(colaRef.current)
    setColaEstado(colaRef.current)
  }, [])
  const [arrastrando, setArrastrando] = useState(false)
  const [visor, setVisor] = useState<Documento | null>(null)
  const entrada = useRef<HTMLInputElement>(null)
  const ojo = useRef<HTMLElement | null>(null)
  const idSiguiente = useRef(0)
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

  const ocupado = cola.some(i => i.estado === 'subiendo')

  /**
   * Entra a la cola SIN subir nada: subir es una decisión aparte, por fila, después de confirmar
   * el tipo. Antes el archivo se subía al elegirlo con el tipo que hubiera quedado en el select.
   */
  function encolar(soltados: File[]) {
    if (consolidado || soltados.length === 0) return
    // El mismo archivo (nombre, tamaño y tipo) no se encola dos veces, ni contra la cola ni dentro
    // del mismo arrastre.
    const nuevos: File[] = []
    for (const f of soltados) {
      if ([...cola.map(i => i.archivo), ...nuevos].some(x => mismoArchivo(x, f))) continue
      nuevos.push(f)
    }
    const { aceptados, rechazados } = clasificarSoltados(nuevos, cola.length)
    if (aceptados.length > 0) {
      setCola(prev => [
        ...prev,
        ...aceptados.map((i): ItemCola => ({
          id: `f${idSiguiente.current++}`, archivo: nuevos[i], tipo: 'otro', vencimiento: '', estado: 'listo',
        })),
      ])
    }
    if (rechazados.length > 0) {
      mostrar(
        rechazados.map(r => (r.error.includes(r.nombre) ? r.error : `${r.nombre}: ${r.error}`)).join(' '),
        false,
      )
    }
  }

  function cambiar(id: string, cambios: Partial<ItemCola>) {
    setCola(prev => prev.map(i => (i.id === id ? { ...i, ...cambios } : i)))
  }

  /** Sube una fila con el flujo de tres pasos. Devuelve si salió bien. */
  async function subirItem(id: string): Promise<boolean> {
    // Se lee la fila VIGENTE: si ya no está (se subió o se quitó) o ya se está subiendo, no se repite,
    // y el tipo y el vencimiento son los que tiene ahora, no los de cuando se pulsó Subir todos.
    const item = colaRef.current.find(i => i.id === id)
    if (!item || item.estado === 'subiendo') return false
    const { archivo } = item
    cambiar(item.id, { estado: 'subiendo', error: undefined })

    const fallar = (error: string) => {
      cambiar(item.id, { estado: 'error', error })
      mostrar(error, false)
      return false
    }

    try {
      // La validación que MANDA es la del servidor; la de la cola ya filtró lo evidente.
      const preparado = await crearUrlSubida(employeeId, archivo.name, archivo.type, archivo.size)
      if (!preparado.ok) return fallar(preparado.error)

      // El archivo va del navegador AL BUCKET, sin pasar por el servidor de Next.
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
        tipo: item.tipo,
        fechaVencimiento: item.vencimiento || null,
      })
      if (!registrado.ok) return fallar(registrado.error)

      setCola(prev => prev.filter(i => i.id !== item.id))
      mostrar(`${archivo.name} agregado`)
      router.refresh()
      return true
    } catch {
      return fallar(`No se pudo subir ${archivo.name}. Revisa tu conexión e intenta de nuevo.`)
    }
  }

  /** En secuencia, no en paralelo: un fallo no tumba a las demás y el servidor no recibe una ráfaga. */
  async function subirTodos() {
    for (const id of colaRef.current.map(i => i.id)) await subirItem(id)
  }

  async function abrir(documentoId: string) {
    const r = await obtenerUrlDescarga(employeeId, documentoId)
    if (!r.ok) { mostrar(r.error, false); return }
    window.open(r.url, '_blank', 'noopener,noreferrer')
  }

  const cerrarVisor = useCallback(() => {
    setVisor(null)
    // El foco vuelve al ojo que abrió el visor, para que quien navega con teclado no pierda su lugar.
    ojo.current?.focus()
  }, [])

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
            <button onClick={() => setAviso(null)}
              className="shrink-0 min-h-11 min-w-11 md:min-h-0 md:min-w-0 flex items-center justify-center hover:opacity-70 transition-opacity"
              aria-label="Cerrar">
              <X className="w-4 h-4" strokeWidth={2} aria-hidden />
            </button>
          )}
        </div>
      )}

      {puedeEditar && (
        <div className="space-y-3">
          <div
            role="button"
            tabIndex={consolidado ? -1 : 0}
            aria-disabled={consolidado}
            aria-label="Arrastra archivos aquí o pulsa para elegirlos"
            onClick={() => { if (!consolidado) entrada.current?.click() }}
            onKeyDown={e => {
              if (consolidado || (e.key !== 'Enter' && e.key !== ' ')) return
              e.preventDefault()
              entrada.current?.click()
            }}
            onDragEnter={e => { e.preventDefault(); if (!consolidado) setArrastrando(true) }}
            onDragOver={e => { e.preventDefault(); if (!consolidado) setArrastrando(true) }}
            onDragLeave={e => {
              // Pasar sobre un hijo de la zona también dispara dragleave: sólo cuenta salir de verdad.
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false)
            }}
            onDrop={e => {
              e.preventDefault()
              setArrastrando(false)
              encolar(Array.from(e.dataTransfer.files))
            }}
            className={`flex flex-col items-center justify-center gap-1 text-center px-4 py-6 min-h-24 rounded-md border-2 border-dashed transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 ${
              consolidado
                ? 'opacity-60 cursor-not-allowed border-brand-20 bg-page'
                : arrastrando
                  ? 'cursor-copy border-brand bg-brand-10'
                  : 'cursor-pointer border-brand-20 bg-page hover:border-brand hover:bg-brand-10'
            }`}
          >
            <Upload className="w-5 h-5 text-brand-60" strokeWidth={2} aria-hidden />
            <p className="text-sm text-ink-100">
              {arrastrando ? 'Suelta los archivos aquí' : 'Arrastra los archivos aquí o pulsa para elegirlos'}
            </p>
            <p className="text-[10px] text-ink-40">
              PDF o imagen, hasta {Math.round(MAX_BYTES / 1024 / 1024)} MB. Hasta {MAX_EN_COLA} archivos a la vez.
            </p>
          </div>
          <input
            ref={entrada}
            type="file"
            multiple
            className="hidden"
            tabIndex={-1}
            accept={TIPOS_PERMITIDOS.join(',')}
            onChange={e => {
              encolar(Array.from(e.target.files ?? []))
              // Sin esto, elegir de nuevo el mismo archivo no dispara change.
              e.target.value = ''
            }}
          />

          {cola.length > 0 && (
            <div className="bg-page border border-brand-10 rounded-md">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-brand-10">
                <p className="flex-1 text-xs text-ink-60">
                  Confirma el tipo de cada documento antes de subirlo.
                </p>
                {cola.length >= 2 && (
                  <Button tamano="tactil" onClick={() => void subirTodos()} disabled={ocupado || isPending}>
                    Subir todos
                  </Button>
                )}
              </div>
              <ul className="divide-y divide-brand-10">
                {cola.map(item => (
                  <li key={item.id} className="px-4 py-3 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] items-end">
                    <div className="min-w-0 sm:self-center">
                      <span className="block text-sm text-ink-100 truncate">{item.archivo.name}</span>
                      <span className="block text-xs text-ink-60">{tamanoLegible(item.archivo.size)}</span>
                      {item.estado === 'error' && item.error && (
                        <span className="block text-xs text-error-150 mt-0.5">{item.error}</span>
                      )}
                    </div>
                    <label className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-brand-60 block mb-1">Tipo</span>
                      <select className={`${INP} w-full min-h-11 md:min-h-0`} value={item.tipo}
                        disabled={item.estado === 'subiendo'}
                        onChange={e => cambiar(item.id, { tipo: e.target.value })}>
                        {TIPOS_DOCUMENTO_MANUAL.map(t => <option key={t.valor} value={t.valor}>{t.label}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-brand-60 block mb-1">
                        Vence (opcional)
                      </span>
                      <input type="date" className={`${INP} w-full min-h-11 md:min-h-0`} value={item.vencimiento}
                        disabled={item.estado === 'subiendo'}
                        onChange={e => cambiar(item.id, { vencimiento: e.target.value })} />
                    </label>
                    <div className="flex items-center gap-1 sm:justify-end">
                      <Button tamano="tactil" disabled={item.estado === 'subiendo' || isPending}
                        onClick={() => void subirItem(item.id)}>
                        {item.estado === 'subiendo' ? (
                          <><Loader2 className="w-4 h-4 animate-spin" strokeWidth={2} aria-hidden />Subiendo…</>
                        ) : item.estado === 'error' ? 'Reintentar' : 'Subir'}
                      </Button>
                      <button onClick={() => setCola(prev => prev.filter(i => i.id !== item.id))}
                        disabled={item.estado === 'subiendo'}
                        className={`${ICONO} hover:text-error-150 disabled:opacity-40`}
                        aria-label={`Quitar ${item.archivo.name}`}>
                        <X className="w-4 h-4" strokeWidth={2} aria-hidden />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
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
                {d.fecha_vencimiento && (
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${COLOR_ESTADO[estado]}`}>
                    {textoVencimiento(d.fecha_vencimiento, hoy)}
                  </span>
                )}
                <button onClick={e => { ojo.current = e.currentTarget; setVisor(d) }}
                  className={`${ICONO} hover:text-brand-100`}
                  aria-label={`Ver ${d.nombre_original}`}>
                  <Eye className="w-4 h-4" strokeWidth={2} aria-hidden />
                </button>
                <button onClick={() => void abrir(d.id)}
                  className={`${ICONO} hover:text-brand-100`}
                  aria-label={`Descargar ${d.nombre_original}`}>
                  <Download className="w-4 h-4" strokeWidth={2} aria-hidden />
                </button>
                {puedeEliminar && (
                  <button onClick={() => borrar(d)} disabled={isPending}
                    className={`${ICONO} hover:text-error-150`}
                    aria-label={`Eliminar ${d.nombre_original}`}>
                    <Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {visor && (
        <VisorDocumento employeeId={employeeId} documento={visor} onCerrar={cerrarVisor} />
      )}
    </div>
  )
}
