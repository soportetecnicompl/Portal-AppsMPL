'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CircleCheck, Download, EyeOff, FilePlus, FolderPlus, Library, Lock, Trash2, TriangleAlert,
} from 'lucide-react'
import { validarDocumento } from '@/lib/rrhh/documentos'
import {
  ETIQUETA_VISIBILIDAD, VISIBILIDADES, tamanoLegible,
  type CarpetaConArchivos, type Visibilidad,
} from '@/lib/rrhh/archivos'
import {
  abrirArchivoDeEmpresa, crearCarpeta, crearUrlSubidaDeEmpresa, eliminarArchivoDeEmpresa,
  eliminarCarpeta, registrarArchivoDeEmpresa,
} from '@/lib/rrhh/archivos-actions'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

/**
 * Los archivos de la empresa.
 *
 * ── Se abren con un enlace firmado, no con una URL fija ──
 * El botón pide la URL al servidor en el momento y la abre. Una URL permanente en el HTML se
 * podría copiar y compartir fuera del portal, y el servidor vuelve a comprobar la visibilidad de
 * la carpeta antes de dar el enlace: esconder una carpeta sin eso sería decoración.
 */
export function ArchivosView({
  carpetas, puedeAdministrar, puedeEliminar,
}: {
  carpetas: CarpetaConArchivos[]
  puedeAdministrar: boolean
  puedeEliminar: boolean
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [subiendoEn, setSubiendoEn] = useState<string | null>(null)
  const [nuevaCarpeta, setNuevaCarpeta] = useState<{ nombre: string; visible: Visibilidad } | null>(null)
  const entradas = useRef<Record<string, HTMLInputElement | null>>({})

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 8000)
  }

  function abrir(id: string) {
    startTransition(async () => {
      const r = await abrirArchivoDeEmpresa(id)
      if (!r.ok) { mostrar(r.error, false); return }
      window.open(r.url, '_blank', 'noopener,noreferrer')
    })
  }

  async function subir(carpetaId: string, archivo: File) {
    const valido = validarDocumento(archivo.name, archivo.type, archivo.size)
    if (!valido.ok) { mostrar(valido.error, false); return }

    setSubiendoEn(carpetaId)
    try {
      const preparado = await crearUrlSubidaDeEmpresa(archivo.name, archivo.type, archivo.size)
      if (!preparado.ok) { mostrar(preparado.error, false); return }

      const respuesta = await fetch(preparado.url, {
        method: 'PUT', body: archivo, headers: { 'content-type': archivo.type },
      })
      if (!respuesta.ok) { mostrar(`No se pudo subir el archivo (${respuesta.status})`, false); return }

      startTransition(async () => {
        const r = await registrarArchivoDeEmpresa({
          carpetaId,
          storagePath: preparado.path,
          nombreOriginal: archivo.name,
          tipoMime: archivo.type,
          bytes: archivo.size,
        })
        if (!r.ok) { mostrar(r.error, false); return }
        mostrar(`"${archivo.name}" quedó publicado`)
        const entrada = entradas.current[carpetaId]
        if (entrada) entrada.value = ''
        router.refresh()
      })
    } finally {
      setSubiendoEn(null)
    }
  }

  function crear() {
    if (!nuevaCarpeta?.nombre.trim()) return
    startTransition(async () => {
      const r = await crearCarpeta({
        nombre: nuevaCarpeta.nombre,
        visiblePara: nuevaCarpeta.visible,
      })
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Carpeta "${nuevaCarpeta.nombre.trim()}" creada`)
      setNuevaCarpeta(null)
      router.refresh()
    })
  }

  function borrarArchivo(id: string, nombre: string) {
    if (!confirm(`¿Borrar "${nombre}"? Se va del portal para todos.`)) return
    startTransition(async () => {
      const r = await eliminarArchivoDeEmpresa(id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar('Archivo eliminado')
      router.refresh()
    })
  }

  function borrarCarpeta(id: string, nombre: string) {
    if (!confirm(`¿Borrar la carpeta "${nombre}"?`)) return
    startTransition(async () => {
      const r = await eliminarCarpeta(id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar('Carpeta eliminada')
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      {puedeAdministrar && (
        <div className="bg-ink-0 border border-brand-10 rounded-md">
          {nuevaCarpeta === null ? (
            <button type="button"
                    onClick={() => setNuevaCarpeta({ nombre: '', visible: 'todos' })}
                    className="w-full flex items-center gap-2 px-4 py-3 text-sm font-medium text-ink-100 hover:bg-brand-10/40 transition-colors">
              <FolderPlus className="w-4 h-4 text-brand-100" strokeWidth={2} aria-hidden />
              Nueva carpeta
            </button>
          ) : (
            <div className="p-4 grid gap-2 sm:grid-cols-[1fr_14rem_auto]">
              <input className={INP} autoFocus placeholder="Nombre de la carpeta"
                     aria-label="Nombre de la carpeta"
                     value={nuevaCarpeta.nombre}
                     onChange={e => setNuevaCarpeta({ ...nuevaCarpeta, nombre: e.target.value })} />
              <select className={INP} value={nuevaCarpeta.visible} aria-label="Quién la ve"
                      onChange={e => setNuevaCarpeta({
                        ...nuevaCarpeta, visible: e.target.value as Visibilidad,
                      })}>
                {VISIBILIDADES.map(v => (
                  <option key={v} value={v}>{ETIQUETA_VISIBILIDAD[v]}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <button type="button" onClick={crear} disabled={isPending || !nuevaCarpeta.nombre.trim()}
                        className="px-4 py-2 rounded-sm bg-brand-100 text-ink-0 text-sm font-medium hover:bg-brand-hover disabled:opacity-50 transition-colors">
                  Crear
                </button>
                <button type="button" onClick={() => setNuevaCarpeta(null)}
                        className="px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {carpetas.length === 0 ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <Library className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">No hay archivos publicados todavía.</p>
          <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
            Acá van el reglamento interno, las políticas y los formularios: lo que cualquiera
            necesita consultar sin tener que pedirlo.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {carpetas.map(({ carpeta, archivos }) => (
            <section key={carpeta.id}
                     className={`bg-ink-0 border rounded-md overflow-hidden ${
                       carpeta.activo ? 'border-brand-10' : 'border-ink-10 opacity-70'
                     }`}>
              <div className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 className="text-subtitle text-brand-100 flex-1 min-w-0">
                  {carpeta.nombre}
                  <span className="text-xs text-ink-40 font-normal ml-2 tabular-nums">
                    {archivos.length}
                  </span>
                </h2>

                {/* La visibilidad se muestra siempre que NO sea para todos: es lo que hace que
                    publicar algo en la carpeta equivocada se note. */}
                {carpeta.visible_para !== 'todos' && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-warning-10 text-warning-150 inline-flex items-center gap-1 shrink-0">
                    <Lock className="w-3 h-3" strokeWidth={2} aria-hidden />
                    {ETIQUETA_VISIBILIDAD[carpeta.visible_para as Visibilidad] ?? carpeta.visible_para}
                  </span>
                )}
                {!carpeta.activo && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-ink-10 text-ink-40 inline-flex items-center gap-1 shrink-0">
                    <EyeOff className="w-3 h-3" strokeWidth={2} aria-hidden />
                    Desactivada
                  </span>
                )}

                {puedeAdministrar && (
                  <>
                    <input ref={el => { entradas.current[carpeta.id] = el }}
                           type="file" className="sr-only" id={`subir-${carpeta.id}`}
                           onChange={e => {
                             const f = e.target.files?.[0]
                             if (f) void subir(carpeta.id, f)
                           }} />
                    <label htmlFor={`subir-${carpeta.id}`}
                           className={`text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-brand hover:text-ink-100 transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                             subiendoEn === carpeta.id || isPending ? 'opacity-50 pointer-events-none' : ''
                           }`}>
                      <FilePlus className="w-3 h-3" strokeWidth={2} aria-hidden />
                      {subiendoEn === carpeta.id ? 'Subiendo…' : 'Subir'}
                    </label>
                  </>
                )}
                {puedeEliminar && archivos.length === 0 && (
                  <button type="button" onClick={() => borrarCarpeta(carpeta.id, carpeta.nombre)}
                          disabled={isPending} aria-label={`Borrar la carpeta ${carpeta.nombre}`}
                          className="p-1 text-ink-40 hover:text-error-150 transition-colors shrink-0">
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  </button>
                )}
              </div>

              {carpeta.descripcion && (
                <p className="px-4 pt-2.5 text-xs text-ink-60 leading-relaxed">{carpeta.descripcion}</p>
              )}

              {archivos.length === 0 ? (
                <p className="px-4 py-5 text-sm text-ink-40">
                  {puedeAdministrar ? 'Todavía no hay nada acá. Subí el primero.' : 'Todavía no hay nada acá.'}
                </p>
              ) : (
                <ul className="divide-y divide-brand-10">
                  {archivos.map(a => (
                    <li key={a.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <button type="button" onClick={() => abrir(a.id)} disabled={isPending}
                              className="text-sm text-brand-100 hover:text-brand-hover underline decoration-brand-30 text-left flex-1 min-w-0 truncate disabled:opacity-50">
                        {a.nombre_original}
                      </button>
                      <span className="text-xs text-ink-40 tabular-nums shrink-0">
                        {tamanoLegible(a.tamano_bytes)} · {a.created_at.slice(0, 10)}
                        {a.subido_por_email && ` · ${a.subido_por_email}`}
                      </span>
                      <button type="button" onClick={() => abrir(a.id)} disabled={isPending}
                              aria-label={`Abrir ${a.nombre_original}`}
                              className="p-1 text-ink-40 hover:text-brand-100 transition-colors shrink-0 disabled:opacity-50">
                        <Download className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                      </button>
                      {puedeEliminar && (
                        <button type="button" onClick={() => borrarArchivo(a.id, a.nombre_original)}
                                disabled={isPending} aria-label={`Borrar ${a.nombre_original}`}
                                className="p-1 text-ink-40 hover:text-error-150 transition-colors shrink-0">
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
