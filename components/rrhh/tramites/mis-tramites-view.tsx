'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Download, FileText, Paperclip, Plus, X } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import { fechaLarga } from '@/lib/rrhh/tramites/marcadores'
import { TIPO_TRAMITE_META, type AdjuntoVisible, type TipoPermisoEspecial, type TramiteVisible } from '@/lib/rrhh/tramites/tipos'
import { cancelarTramite, descargarDocumentoTramite } from '@/lib/rrhh/tramites/tramites-actions'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { ChipEstado } from './chip-estado'
import { ConversacionTramite } from './conversacion-tramite'
import { NuevoTramiteForm } from './nuevo-tramite-form'

interface Props {
  /** Solo lo que pasó por `aVisible`: nunca `datos`, ni el texto resuelto, ni el sueldo. */
  tramites: TramiteVisible[]
  comentarios: Record<string, Comentario[]>
  adjuntos: Record<string, AdjuntoVisible>
  miEmail: string
  permisos: TipoPermisoEspecial[]
  /** El día de Honduras ('AAAA-MM-DD'), calculado por la página. */
  hoy: string
}

type Aviso = { texto: string; tono: 'ok' | 'aviso' | 'error' }
type Respuesta = { ok: true; url?: string } | { ok: false; error: string }

const FALLO = 'No se pudo completar la acción. Inténtalo de nuevo en un momento.'
const TONO = { ok: 'text-success-150', aviso: 'text-warning-150', error: 'text-error-150' } as const

/** El día en letras de un instante (`created_at`), en la hora de Honduras. */
const diaDe = (instante: string | null) => (instante ? fechaLarga(fechaEnHonduras(new Date(instante))) : '')

/** Autoservicio: lo que pedí y en qué va. Móvil primero: tarjetas, sin tablas. */
export function MisTramitesView({ tramites, comentarios, adjuntos, miEmail, permisos, hoy }: Props) {
  const router = useRouter()
  const [nuevo, setNuevo] = useState(false)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [isPending, startTransition] = useTransition()
  // Cubre el doble clic que llega antes de que `isPending` deshabilite los botones.
  const enCurso = useRef(false)

  function correr(accion: () => Promise<Respuesta>, confirmar?: string) {
    if (enCurso.current) return
    if (confirmar && !window.confirm(confirmar)) return
    enCurso.current = true
    setAviso(null)
    startTransition(async () => {
      try {
        const r = await accion()
        if (!r.ok) { setAviso({ texto: r.error, tono: 'error' }); return }
        if (r.url) window.open(r.url, '_blank', 'noopener')
        else router.refresh()
      } catch {
        setAviso({ texto: FALLO, tono: 'error' })
      } finally {
        enCurso.current = false
      }
    })
  }

  return (
    <div className="space-y-4">
      {!nuevo && (
        <div className="flex justify-end">
          <Button icono={<Plus className="w-4 h-4" aria-hidden />} onClick={() => { setAviso(null); setNuevo(true) }}>
            Nuevo trámite
          </Button>
        </div>
      )}
      {nuevo && (
        <NuevoTramiteForm permisos={permisos} hoy={hoy} onCancelar={() => setNuevo(false)} onListo={a => {
          setNuevo(false)
          setAviso(a === null ? { texto: 'Listo: tu trámite le llegó a RRHH.', tono: 'ok' } : { texto: a, tono: 'aviso' })
          router.refresh()
        }} />
      )}

      <div aria-live="polite">
        {aviso && (
          <p role={aviso.tono === 'error' ? 'alert' : 'status'} className={`text-sm ${TONO[aviso.tono]}`}>{aviso.texto}</p>
        )}
      </div>

      {tramites.length === 0 ? (
        <EstadoVacio icono={FileText} titulo="Todavía no has pedido ningún trámite"
                     texto="Desde aquí pides una constancia de trabajo o le escribes a RRHH, y ves en qué va cada pedido." />
      ) : (
        <ul className="space-y-3">
          {tramites.map(t => {
            const adjunto = adjuntos[t.id]
            const resuelto = diaDe(t.resuelto_el)
            return (
              <li key={t.id} aria-label={t.asunto} className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-ink-40">
                      {TIPO_TRAMITE_META[t.tipo].label} · {diaDe(t.created_at)}{t.numero ? ` · No. ${t.numero}` : ''}
                    </p>
                    <p className="text-sm text-ink-100 font-medium break-words">{t.asunto}</p>
                  </div>
                  <ChipEstado estado={t.estado} />
                </div>
                {t.descripcion && <p className="text-sm text-ink-60 whitespace-pre-wrap break-words">{t.descripcion}</p>}
                {t.destinatario && <p className="text-xs text-ink-60 break-words">Para: {t.destinatario}</p>}
                {t.permiso && (
                  <p className="text-xs text-ink-60">
                    Del {fechaLarga(t.permiso.desde)} al {fechaLarga(t.permiso.hasta)} · {t.permiso.dias}{' '}
                    {t.permiso.unidad === 'dias_habiles' ? 'días hábiles' : 'días calendario'}
                  </p>
                )}
                {t.resolucion && (
                  <p className="text-xs text-ink-60 whitespace-pre-wrap break-words">
                    <strong className="text-ink-100">Respuesta de RRHH{resuelto ? ` (${resuelto})` : ''}:</strong> {t.resolucion}
                  </p>
                )}
                {(t.documento_id || adjunto || t.estado === 'pendiente') && (
                  <div className="flex flex-wrap gap-2">
                    {t.documento_id && (
                      <Button tamano="sm" icono={<Download className="w-3.5 h-3.5" aria-hidden />} disabled={isPending}
                              onClick={() => correr(() => descargarDocumentoTramite(t.id, t.documento_id!))}>Descargar constancia</Button>
                    )}
                    {adjunto && (
                      <Button tamano="sm" variante="secundario" icono={<Paperclip className="w-3.5 h-3.5" aria-hidden />} disabled={isPending}
                              className="max-w-full break-all" onClick={() => correr(() => descargarDocumentoTramite(t.id, adjunto.id))}>{adjunto.nombre}</Button>
                    )}
                    {t.estado === 'pendiente' && (
                      <Button tamano="sm" variante="secundario" icono={<X className="w-3.5 h-3.5" aria-hidden />} disabled={isPending}
                              onClick={() => correr(() => cancelarTramite(t.id), `¿Cancelar "${t.asunto}"? RRHH ya no lo va a atender.`)}>
                        Cancelar trámite
                      </Button>
                    )}
                  </div>
                )}
                <ConversacionTramite tramiteId={t.id} comentarios={comentarios[t.id] ?? []} miEmail={miEmail} />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
