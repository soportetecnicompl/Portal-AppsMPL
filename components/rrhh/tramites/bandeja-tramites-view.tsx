'use client'
import { useId, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, CircleCheck, Download, Eye, Inbox, Paperclip, TriangleAlert, X } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import { motivoRechazoSchema } from '@/lib/rrhh/tramites/esquemas'
import { TIPOS_APROBABLES, TODAVIA_NO } from '@/lib/rrhh/tramites/estados'
import { fechaLarga } from '@/lib/rrhh/tramites/marcadores'
import {
  ESTADO_TRAMITE_META, ESTADOS_TRAMITE, MAX_RESOLUCION, TIPO_TRAMITE_META, TIPOS_TRAMITE, esConstancia,
  type AdjuntoVisible, type EstadoTramite, type TipoTramite, type TramiteEnBandeja,
} from '@/lib/rrhh/tramites/tipos'
import { aprobarTramite, rechazarTramite, vistaPreviaConstancia } from '@/lib/rrhh/tramites/admin-actions'
import { descargarDocumentoTramite } from '@/lib/rrhh/tramites/tramites-actions'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { ChipEstado } from './chip-estado'
import { ConversacionTramite } from './conversacion-tramite'

const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'
const FALLO = 'No se pudo completar la acción. Inténtalo de nuevo en un momento.'

interface Props {
  /** Solo renglones de `getBandeja` (pasaron por `aVisible`): nunca `datos`, el texto resuelto ni el sueldo. */
  tramites: TramiteEnBandeja[]
  comentarios: Record<string, Comentario[]>
  adjuntos: Record<string, AdjuntoVisible>
  miEmail: string
  truncada: boolean
}

type Respuesta = { ok: true; aviso?: string } | { ok: true; url: string } | { ok: false; error: string }
/** Lo que se muestra de una vista previa: el texto YA enmascarado por el servidor y lo que falta. */
type Previa = { cuerpo: string; faltantes: string[]; desconocidos: string[] }
const NINGUNO: ReadonlySet<string> = new Set()
const NO_EMITE = 'No se puede aprobar hasta que se corrija lo que falta: corrige el expediente o la plantilla en Catálogos y vuelve a cargar el texto.'

/** El día en letras de un instante, en la hora de Honduras. */
const diaDe = (instante: string | null) => (instante ? fechaLarga(fechaEnHonduras(new Date(instante))) : '')

function antiguedad(t: TramiteEnBandeja): string {
  if (t.diasPendiente === null) return t.solicitante
  if (t.diasPendiente === 0) return `${t.solicitante} · pedido hoy`
  return `${t.solicitante} · hace ${t.diasPendiente} ${t.diasPendiente === 1 ? 'día' : 'días'}`
}

/**
 * La bandeja de RRHH. Lo que se puede hacer en cada renglón lo decidió el servidor (`noAprobar`,
 * `noRechazar`, con la misma regla que aplica la acción); la pantalla solo se cuida de no ofrecer
 * de más. El aviso de éxito vive acá y no en el renglón: tras el refresh, el renglón resuelto sale
 * del filtro de pendientes y se llevaría su estado.
 *
 * Un renglón recién resuelto esconde sus acciones ya, sin esperar al refresh. La marca va atada a
 * las props con que se resolvió: cuando llegan props nuevas, manda lo que diga el servidor.
 *
 * Una constancia que se puede aprobar ofrece ver el texto que se va a emitir (`vistaPreviaConstancia`):
 * llega con el sueldo y el número ya enmascarados por el servidor y se pinta como TEXTO en un `<pre>`.
 * Esta vista nunca escribe un monto propio. Si al texto le faltan datos o usa marcadores que no
 * existen, Aprobar se deshabilita con el motivo: el servidor lo rechazaría igual.
 */
export function BandejaTramitesView({ tramites, comentarios, adjuntos, miEmail, truncada }: Props) {
  const idEstado = useId()
  const idTipo = useId()
  const [estado, setEstado] = useState<EstadoTramite | 'todos'>('pendiente')
  const [tipo, setTipo] = useState<TipoTramite | 'todos'>('todos')
  const [aviso, setAviso] = useState<string | null>(null)
  const [resueltos, setResueltos] = useState<{ de: TramiteEnBandeja[]; ids: ReadonlySet<string> }>({ de: tramites, ids: NINGUNO })
  const ocultos = resueltos.de === tramites ? resueltos.ids : NINGUNO

  function alResolver(id: string, texto: string) {
    setAviso(texto)
    setResueltos(r => ({ de: tramites, ids: new Set([...(r.de === tramites ? r.ids : NINGUNO), id]) }))
  }

  // Las dos lecturas del servidor no son atómicas: un trámite resuelto entre una y otra podría venir dos veces.
  const unicos = useMemo(() => {
    const vistos = new Set<string>()
    return tramites.filter(t => (vistos.has(t.id) ? false : (vistos.add(t.id), true)))
  }, [tramites])
  const visibles = useMemo(
    () => unicos.filter(t => (estado === 'todos' || t.estado === estado) && (tipo === 'todos' || t.tipo === tipo)),
    [unicos, estado, tipo],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={idEstado} className="text-xs text-ink-60">Estado</label>
          <select id={idEstado} className={INP} value={estado} onChange={e => setEstado(e.target.value as EstadoTramite | 'todos')}>
            <option value="todos">Todos</option>
            {ESTADOS_TRAMITE.map(e => <option key={e} value={e}>{ESTADO_TRAMITE_META[e].label}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={idTipo} className="text-xs text-ink-60">Tipo</label>
          <select id={idTipo} className={INP} value={tipo} onChange={e => setTipo(e.target.value as TipoTramite | 'todos')}>
            <option value="todos">Todos</option>
            {TIPOS_TRAMITE.map(x => <option key={x} value={x}>{TIPO_TRAMITE_META[x].label}</option>)}
          </select>
        </div>
      </div>

      {truncada && (
        <p className="text-sm text-warning-150 flex items-center gap-2">
          <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
          Hay más trámites de los que se muestran: van primero los pendientes y después los resueltos más recientes.
        </p>
      )}

      {/* Región viva persistente (una sola): así el lector anuncia el aviso cuando aparece. */}
      <div role="status">
        {aviso && (
          <p className="flex items-center gap-2 px-4 py-2.5 text-sm rounded-md border bg-success-10 text-success-200 border-success-150/25">
            <CircleCheck className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
            {aviso}
          </p>
        )}
      </div>

      {visibles.length === 0 ? (
        <EstadoVacio icono={Inbox} titulo="No hay trámites con ese filtro" />
      ) : (
        <ul className="space-y-3">
          {visibles.map(t => (
            <FilaBandeja key={t.id} t={t} comentarios={comentarios[t.id] ?? []} adjunto={adjuntos[t.id]} miEmail={miEmail}
                         recienResuelto={ocultos.has(t.id)} onIntento={() => setAviso(null)}
                         onResuelto={texto => alResolver(t.id, texto)} />
          ))}
        </ul>
      )}
    </div>
  )
}

function FilaBandeja({ t, comentarios, adjunto, miEmail, recienResuelto, onIntento, onResuelto }: {
  t: TramiteEnBandeja; comentarios: Comentario[]; adjunto: AdjuntoVisible | undefined; miEmail: string
  recienResuelto: boolean; onIntento: () => void; onResuelto: (texto: string) => void
}) {
  const router = useRouter()
  const idTexto = useId()
  const [isPending, startTransition] = useTransition()
  // Cubre el doble clic que llega antes de que `isPending` deshabilite los botones.
  const enCurso = useRef(false)
  const [modo, setModo] = useState<'nada' | 'aprobar' | 'rechazar'>('nada')
  const [texto, setTexto] = useState('')
  const [error, setError] = useState<string | null>(null)
  // La URL firmada de la última descarga que salió bien: el enlace de respaldo si el navegador
  // bloqueó la pestaña (Safari/iPad lo hace tras el await). Dura 60 segundos.
  const [enlace, setEnlace] = useState<string | null>(null)
  const [previa, setPrevia] = useState<Previa | null>(null)

  /** Lee el texto que se va a emitir. No escribe ni gasta número; el mismo `ref` cubre el doble clic. */
  function verPrevia() {
    if (enCurso.current) return
    enCurso.current = true
    setError(null)
    startTransition(async () => {
      try {
        const r = await vistaPreviaConstancia(t.id)
        if (!r.ok) { setError(r.error); return }
        setPrevia({ cuerpo: r.cuerpo, faltantes: r.faltantes, desconocidos: r.desconocidos })
      } catch {
        setError(FALLO)
      } finally {
        enCurso.current = false
      }
    })
  }

  function correr(accion: () => Promise<Respuesta>, exito: string | null) {
    if (enCurso.current) return
    enCurso.current = true
    setError(null)
    setEnlace(null)
    if (exito) onIntento()
    startTransition(async () => {
      try {
        const r = await accion()
        if (!r.ok) { setError(r.error); return }
        if ('url' in r) {
          window.open(r.url, '_blank', 'noopener,noreferrer')
          setEnlace(r.url)
          return
        }
        setModo('nada')
        setTexto('')
        // Un aviso del servidor (p. ej. fechas de un permiso corridas por feriados) va junto al éxito.
        if (exito) onResuelto('aviso' in r && r.aviso ? `${exito} ${r.aviso}` : exito)
        router.refresh()
      } catch {
        setError(FALLO)
      } finally {
        enCurso.current = false
      }
    })
  }

  function confirmar() {
    if (modo === 'rechazar') {
      // El mismo esquema y el mismo mensaje que la acción, antes de llamarla.
      const r = motivoRechazoSchema.safeParse(texto)
      if (!r.success) { setError(r.error.issues[0]?.message ?? FALLO); return }
      correr(() => rechazarTramite(t.id, r.data), `Rechazaste "${t.asunto}". La persona ya puede leer el motivo.`)
    } else {
      correr(() => aprobarTramite(t.id, texto), `Aprobaste "${t.asunto}".`)
    }
  }

  // Recién resuelto acá: sin acciones hasta que el refresh traiga lo que diga el servidor.
  const pendiente = t.estado === 'pendiente' && !recienResuelto
  // Aprobar: lo permite el servidor Y el tipo está en el conjunto compartido de estados.ts.
  const motivoAprobar = t.noAprobar ?? (TIPOS_APROBABLES.has(t.tipo) ? null : TODAVIA_NO)
  const puedeAprobar = motivoAprobar === null
  const puedeRechazar = t.noRechazar === null
  const conPrevia = pendiente && puedeAprobar && esConstancia(t.tipo)
  // La vista previa ya dijo que no se va a poder emitir: Aprobar se deshabilita con el motivo.
  const noEmite = previa !== null && (previa.faltantes.length > 0 || previa.desconocidos.length > 0)
  // Un solo texto cuando los dos dicen lo mismo (el trámite propio).
  const motivos = [...new Set([motivoAprobar, t.noRechazar].filter((x): x is string => x !== null))]
  const resuelto = diaDe(t.resuelto_el)

  return (
    <li aria-label={t.asunto} className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-ink-40">
            {TIPO_TRAMITE_META[t.tipo].label} · {diaDe(t.created_at)}{t.numero ? ` · No. ${t.numero}` : ''}
          </p>
          <h2 className="text-sm text-ink-100 font-medium break-words">{t.asunto}</h2>
          <p className="text-xs text-ink-60">{antiguedad(t)}</p>
        </div>
        <ChipEstado estado={t.estado} />
      </div>
      {t.descripcion && <p className="text-sm text-ink-60 whitespace-pre-wrap break-words">{t.descripcion}</p>}
      {t.destinatario && <p className="text-xs text-ink-60 break-words">Para: {t.destinatario}</p>}
      {t.permiso && (
        <p className="text-xs text-ink-60">
          {t.permiso.etiqueta}: del {fechaLarga(t.permiso.desde)} al {fechaLarga(t.permiso.hasta)} · {t.permiso.dias}{' '}
          {t.permiso.unidad === 'dias_habiles' ? 'días hábiles' : 'días calendario'}
        </p>
      )}
      {t.resolucion && (
        <p className="text-xs text-ink-60 whitespace-pre-wrap break-words">
          <strong className="text-ink-100">Resolución{resuelto ? ` (${resuelto})` : ''}:</strong> {t.resolucion}
        </p>
      )}
      {t.estado === 'aprobada' && t.descargaConstancia && t.documento_id && (
        <Button tamano="tactil" icono={<Download className="w-3.5 h-3.5" aria-hidden />} disabled={isPending}
                onClick={() => correr(() => descargarDocumentoTramite(t.id, t.documento_id!), null)}>
          Descargar constancia
        </Button>
      )}
      {adjunto && (
        <Button tamano="tactil" variante="secundario" icono={<Paperclip className="w-3.5 h-3.5" aria-hidden />} disabled={isPending}
                className="max-w-full break-all" onClick={() => correr(() => descargarDocumentoTramite(t.id, adjunto.id), null)}>
          {adjunto.nombre}
        </Button>
      )}
      {enlace && (
        <p className="text-xs text-ink-60">
          <a href={enlace} target="_blank" rel="noopener noreferrer" className="text-brand-100 underline">
            ¿No se abrió? Abre la descarga aquí
          </a>{' '}(el enlace dura un minuto)
        </p>
      )}

      {pendiente && modo === 'nada' && (
        <div className="space-y-1">
          {(puedeAprobar || puedeRechazar) && (
            <div className="flex flex-wrap items-center justify-between md:justify-start gap-3">
              {(puedeAprobar || conPrevia) && (
                <div className="flex flex-wrap items-center gap-3">
                  {puedeAprobar && (
                    <Button tamano="tactil" icono={<Check className="w-3.5 h-3.5" aria-hidden />} disabled={isPending || noEmite}
                            onClick={() => { setError(null); setModo('aprobar') }}>Aprobar</Button>
                  )}
                  {conPrevia && (
                    <Button tamano="tactil" variante="terciario" icono={<Eye className="w-3.5 h-3.5" aria-hidden />} disabled={isPending}
                            onClick={verPrevia}>
                      {previa ? 'Volver a cargar el texto' : 'Ver el texto que se va a emitir'}
                    </Button>
                  )}
                </div>
              )}
              {puedeRechazar && (
                <div>
                  <Button tamano="tactil" variante="secundario" icono={<X className="w-3.5 h-3.5" aria-hidden />} disabled={isPending}
                          onClick={() => { setError(null); setModo('rechazar') }}>Rechazar</Button>
                </div>
              )}
            </div>
          )}
          {motivos.map(mo => <p key={mo} className="text-xs text-ink-60">{mo}</p>)}
          {conPrevia && noEmite && <p className="text-xs text-warning-150">{NO_EMITE}</p>}
        </div>
      )}

      {conPrevia && previa && (
        <div className="space-y-1">
          <p className="text-xs text-ink-60">El texto que se va a emitir (el sueldo y el número se ven al emitir):</p>
          <pre className="whitespace-pre-wrap break-words font-sans text-sm text-ink-100 bg-page border border-brand-10 rounded-sm p-3">
            {previa.cuerpo}
          </pre>
          {previa.faltantes.length > 0 && (
            <p className="text-xs text-warning-150">Faltan datos: {previa.faltantes.join(', ')}. No se va a poder emitir.</p>
          )}
          {previa.desconocidos.length > 0 && (
            <p className="text-xs text-warning-150">La plantilla usa marcadores que no existen: {previa.desconocidos.join(', ')}.</p>
          )}
        </div>
      )}

      {pendiente && modo !== 'nada' && (
        <div className="space-y-2">
          {modo === 'aprobar' && t.tipo === 'constancia_con_sueldo' && (
            <p className="flex items-start gap-2 text-xs text-warning-150 bg-warning-150/10 rounded-sm p-2.5">
              <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
              <span>Se emitirá una constancia que incluye el sueldo de {t.solicitante}.</span>
            </p>
          )}
          <label htmlFor={idTexto} className="block text-xs text-ink-60">
            {modo === 'rechazar' ? 'Motivo del rechazo (la persona lo va a leer)' : 'Respuesta para la persona (opcional)'}
          </label>
          <textarea id={idTexto} className={`${INP} w-full`} value={texto} maxLength={MAX_RESOLUCION}
                    onChange={e => setTexto(e.target.value)} />
          <div className="flex flex-wrap gap-3">
            <Button tamano="tactil" variante={modo === 'rechazar' ? 'destructivo' : 'primario'} cargando={isPending}
                    disabled={isPending} onClick={confirmar}>
              {modo === 'rechazar' ? 'Confirmar rechazo' : 'Confirmar aprobación'}
            </Button>
            <Button tamano="tactil" variante="terciario" disabled={isPending}
                    onClick={() => { setModo('nada'); setTexto(''); setError(null) }}>Volver</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      <ConversacionTramite tramiteId={t.id} comentarios={comentarios} miEmail={miEmail} />
    </li>
  )
}
