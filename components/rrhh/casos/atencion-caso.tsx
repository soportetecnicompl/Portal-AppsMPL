'use client'
import { useId, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Download } from 'lucide-react'
import { diasHasta, TIPOS_PERMITIDOS, validarDocumento } from '@/lib/rrhh/documentos'
import {
  archivarCaso, crearUrlDocumentoCaso, descargarDocumentoCaso, escribirEnCaso, registrarDocumentoCaso, resolverCaso,
} from '@/lib/rrhh/casos/atencion-actions'
import { ESTADO_CASO_META, RUTA_CASOS, TIPO_CASO_META, type TipoMensaje, type VistaParaAtender } from '@/lib/rrhh/casos/tipos'
import { fechaLarga } from '@/lib/rrhh/tramites/marcadores'
import { Button } from '@/components/ui/button'
import { Declaracion } from './declaracion'

const FALLO = 'No se pudo completar la acción en el caso, inténtalo de nuevo'
const FALLO_DOCUMENTO = 'No se pudo preparar el archivo, inténtalo de nuevo'
const SIN_RESOLUCION = 'Escribe cómo se resolvió el caso'
const BOTON = 'min-h-11 md:min-h-0'
const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors min-h-24'
const TARJETA = 'bg-ink-0 border border-brand-10 rounded-md px-4 py-3'
const TITULO = 'text-xs font-semibold text-ink-60'

type TipoDeRrhh = 'nota_interna' | 'a_quien_reporta'

const ETIQUETA_MENSAJE: Record<TipoMensaje, string> = {
  nota_interna: 'Nota interna · solo quienes atienden',
  a_quien_reporta: 'Mensaje a quien reportó',
  de_quien_reporta: 'De quien reportó',
}

/**
 * La acción en curso de un bloque: un clic a la vez, el error de la acción tal cual y, si algo lanza,
 * el genérico. Sin `router.refresh()`: cada acción de atención llama a `revalidatePath`, y con eso
 * Next vuelve a pintar esta página en la misma respuesta (un `abrir` en el rastro). Refrescar además
 * dejaría un segundo `abrir` por acción.
 */
function useAccion(generico: string) {
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const enviando = useRef(false)

  function correr(accion: () => Promise<{ ok: true } | { ok: false; error: string }>, alTerminar?: () => void) {
    if (enviando.current) return
    enviando.current = true
    setError(null)
    startTransition(async () => {
      try {
        const r = await accion()
        if (!r.ok) {
          setError(r.error)
          return
        }
        alTerminar?.()
      } catch {
        setError(generico)
      } finally {
        enviando.current = false
      }
    })
  }

  return { error, setError, isPending, correr }
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/**
 * La declaración antes de atender (Ruling 8). "No" refresca la página, que ahora sí trae el caso; "Sí"
 * aparta a la persona del caso, así que vuelve a Casos (esta página ya le daría 404).
 */
export function DeclararParaAtender({ casoId }: { casoId: string }) {
  const router = useRouter()
  return (
    <Declaracion
      casoId={casoId}
      alDeclarar={involucrado => (involucrado ? router.replace(RUTA_CASOS) : router.refresh())}
    />
  )
}

/**
 * El caso completo para quien lo atiende (designado y ya declarado): encabezado, quién reportó (el
 * nombre, o "Anónimo"), descripción, involucrados, documentos, la cronología por `n` y lo que se puede
 * hacer según el estado. Llega solo la proyección `VistaParaAtender`: sin correos ni fichas. `hoy` lo
 * pone la página (servidor) para contar los días: el cliente no calcula la fecha.
 *
 * Abierto (nuevo o en atención): se escribe (por defecto una nota interna) y se suben documentos; en
 * atención, además, se resuelve. Resuelto: solo archivar. Archivado: solo leer y descargar.
 */
export function AtencionCaso({ vista, hoy }: { vista: VistaParaAtender; hoy: string }) {
  const id = useId()
  const abierto = vista.estado === 'nuevo' || vista.estado === 'en_atencion'
  const hasta = vista.resueltoDia ?? hoy
  const dias = Math.max(0, diasHasta(hasta, vista.creadoDia))
  const mensajes = [...vista.mensajes].sort((a, b) => a.n - b.n)

  return (
    <div className="space-y-5">
      <div className={`${TARJETA} space-y-1`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-ink-100">{TIPO_CASO_META[vista.tipo].label}</h2>
          <span className="text-xs font-medium text-brand-100">{ESTADO_CASO_META[vista.estado].label}</span>
        </div>
        <p className="text-xs text-ink-60">
          Reportado el {fechaLarga(vista.creadoDia)} ·{' '}
          {vista.resueltoDia
            ? `resuelto el ${fechaLarga(vista.resueltoDia)}, en ${plural(dias, 'día', 'días')}`
            : `${plural(dias, 'día', 'días')} desde el reporte`}
        </p>
        <p className="text-xs text-ink-60 break-words">
          {vista.designados.length === 0 ? 'Sin designar' : `Designado a ${vista.designados.join(', ')}`}
        </p>
      </div>

      <section aria-labelledby={`${id}-quien`} className="space-y-1">
        <h3 id={`${id}-quien`} className={TITULO}>Quién reportó</h3>
        <p className="text-sm text-ink-100 break-words">{vista.reportadoPor ?? 'Anónimo'}</p>
      </section>

      <section aria-labelledby={`${id}-descripcion`} className="space-y-1">
        <h3 id={`${id}-descripcion`} className={TITULO}>Descripción</h3>
        <p className="text-xs text-ink-60">
          {vista.fechaHechos ? `Hechos del ${fechaLarga(vista.fechaHechos)}` : 'Sin fecha de los hechos'}
        </p>
        <p className="text-sm text-ink-100 whitespace-pre-wrap break-words">{vista.descripcion}</p>
      </section>

      <section aria-labelledby={`${id}-involucrados`} className="space-y-1">
        <h3 id={`${id}-involucrados`} className={TITULO}>Involucrados</h3>
        {vista.involucrados.length === 0 ? (
          <p className="text-sm text-ink-60">No se indicó a nadie.</p>
        ) : (
          <ul className="text-sm text-ink-100 list-disc pl-5">
            {vista.involucrados.map((nombre, i) => <li key={i} className="break-words">{nombre}</li>)}
          </ul>
        )}
      </section>

      <Documentos casoId={vista.id} documentos={vista.documentos} puedeSubir={abierto} />

      <section aria-labelledby={`${id}-cronologia`} className="space-y-3">
        <h3 id={`${id}-cronologia`} className={TITULO}>Cronología</h3>
        {mensajes.length === 0 ? (
          <p className="text-sm text-ink-60">Todavía no hay mensajes en este caso.</p>
        ) : (
          <ol aria-labelledby={`${id}-cronologia`} className="space-y-2">
            {mensajes.map(msj => (
              <li key={msj.n}
                  className={`rounded-md border px-4 py-3 ${msj.tipo === 'nota_interna' ? 'bg-page border-brand-20 border-dashed' : 'bg-ink-0 border-brand-10'}`}>
                <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-semibold text-ink-100">{ETIQUETA_MENSAJE[msj.tipo]}</span>
                  {msj.autor && <span className="text-ink-60 break-words">{msj.autor}</span>}
                  <span className="text-ink-60">{fechaLarga(msj.dia)}</span>
                </p>
                <p className="text-sm text-ink-100 mt-1 whitespace-pre-wrap break-words">{msj.texto}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {vista.resolucion !== null && (
        <section aria-labelledby={`${id}-resolucion`} className="space-y-1">
          <h3 id={`${id}-resolucion`} className={TITULO}>Resolución</h3>
          <p className="text-sm text-ink-100 whitespace-pre-wrap break-words">{vista.resolucion}</p>
        </section>
      )}

      {abierto && <Compositor casoId={vista.id} conNombre={vista.conNombre} />}
      {vista.estado === 'en_atencion' && <Resolver casoId={vista.id} />}
      {vista.estado === 'resuelto' && <Archivar casoId={vista.id} />}
      {vista.estado === 'archivado' && (
        <p className="text-sm text-ink-60">Este caso está archivado: ya no se puede modificar.</p>
      )}
    </div>
  )
}

function Documentos({ casoId, documentos, puedeSubir }: {
  casoId: string
  documentos: VistaParaAtender['documentos']
  puedeSubir: boolean
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const { error, setError, isPending, correr } = useAccion(FALLO_DOCUMENTO)
  const [guardado, setGuardado] = useState(false)

  function descargar(documentoId: string) {
    setGuardado(false)
    correr(async () => {
      const r = await descargarDocumentoCaso(casoId, documentoId)
      if (r.ok) window.open(r.url, '_blank', 'noopener,noreferrer')
      return r.ok ? { ok: true } : r
    })
  }

  /** URL firmada, PUT con SOLO los bytes y el content-type (sin FormData ni metadata), y luego el registro. */
  function subir(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (input.current) input.current.value = ''
    if (!f) return
    setGuardado(false)
    const v = validarDocumento(f.name, f.type, f.size)
    if (!v.ok) {
      setError(v.error)
      return
    }
    correr(async () => {
      const u = await crearUrlDocumentoCaso(casoId, f.name, f.type, f.size)
      if (!u.ok) return u
      const put = await fetch(u.url, { method: 'PUT', body: f, headers: { 'content-type': f.type } })
      if (!put.ok) return { ok: false, error: `No se pudo subir el archivo ${f.name}. Revisa tu conexión e inténtalo de nuevo.` }
      return registrarDocumentoCaso(casoId, { path: u.path, nombre: f.name, tipoMime: f.type, bytes: f.size })
    }, () => setGuardado(true))
  }

  return (
    <section aria-labelledby={`${id}-titulo`} className="space-y-2">
      <h3 id={`${id}-titulo`} className={TITULO}>Documentos</h3>
      {documentos.length === 0 ? (
        <p className="text-sm text-ink-60">Sin documentos.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {documentos.map(d => (
            <li key={d.id}>
              <Button variante="terciario" onClick={() => descargar(d.id)} disabled={isPending}
                      icono={<Download className="w-4 h-4" aria-hidden />}
                      className={`${BOTON} w-full sm:w-auto justify-start break-all`}>
                {d.nombre}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {puedeSubir && (
        <div>
          <label htmlFor={`${id}-subir`} className="block text-xs text-ink-60 mb-1">
            Subir un documento (PDF o imagen de hasta 10 MB)
          </label>
          <input id={`${id}-subir`} ref={input} type="file" accept={TIPOS_PERMITIDOS.join(',')} disabled={isPending}
                 className="block w-full text-sm text-ink-60 min-h-11 md:min-h-0" onChange={subir} />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      <p role="status" className="text-sm text-ink-60">{guardado && 'Documento guardado.'}</p>
    </section>
  )
}

function Compositor({ casoId, conNombre }: { casoId: string; conNombre: boolean }) {
  const id = useId()
  const [tipo, setTipo] = useState<TipoDeRrhh>('nota_interna')
  const [texto, setTexto] = useState('')
  const { error, isPending, correr } = useAccion(FALLO)
  const vacio = texto.trim() === ''
  const esNota = tipo === 'nota_interna'

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (vacio) return
    // Tras cada envío, de vuelta a Nota interna: el siguiente texto no le llega por descuido a quien reportó.
    correr(() => escribirEnCaso(casoId, tipo, texto), () => {
      setTexto('')
      setTipo('nota_interna')
    })
  }

  return (
    <form onSubmit={enviar} aria-labelledby={`${id}-titulo`} className={`${TARJETA} space-y-3`}>
      <h3 id={`${id}-titulo`} className="text-sm font-semibold text-ink-100">Escribir en el caso</h3>
      <fieldset className="flex flex-col sm:flex-row gap-x-4 gap-y-1">
        <legend className="sr-only">Tipo de mensaje</legend>
        {(['nota_interna', 'a_quien_reporta'] as const).map(t => (
          <label key={t} className="inline-flex items-center gap-2 text-sm text-ink-100 min-h-11 md:min-h-0">
            <input type="radio" name={`${id}-tipo`} value={t} checked={tipo === t} onChange={() => setTipo(t)} />
            {t === 'nota_interna' ? 'Nota interna' : 'Mensaje a quien reportó'}
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-ink-60">
        {esNota
          ? 'Solo la ven quienes atienden el caso.'
          : conNombre
            ? 'Lo verá quien reportó en Mis casos y le llegará un aviso.'
            : 'Lo verá quien reportó cuando siga el caso con su código.'}
      </p>
      <div>
        <label htmlFor={`${id}-texto`} className="block text-xs text-ink-60 mb-1">
          {esNota ? 'Nota' : 'Mensaje'}
        </label>
        <textarea id={`${id}-texto`} className={INP} value={texto} onChange={e => setTexto(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit" className={`${BOTON} w-full sm:w-auto`} cargando={isPending} disabled={vacio || isPending}>
          {esNota ? 'Guardar nota' : 'Enviar mensaje'}
        </Button>
      </div>
    </form>
  )
}

function Resolver({ casoId }: { casoId: string }) {
  const id = useId()
  const [abierto, setAbierto] = useState(false)
  const [resolucion, setResolucion] = useState('')
  const [mensaje, setMensaje] = useState('')
  const { error, setError, isPending, correr } = useAccion(FALLO)

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (resolucion.trim() === '') {
      setError(SIN_RESOLUCION)
      return
    }
    correr(() => resolverCaso(casoId, resolucion, mensaje.trim() === '' ? null : mensaje))
  }

  if (!abierto) {
    return (
      <Button variante="secundario" onClick={() => setAbierto(true)} className={`${BOTON} w-full sm:w-auto`}>
        Resolver
      </Button>
    )
  }

  return (
    <form onSubmit={enviar} aria-labelledby={`${id}-titulo`} className={`${TARJETA} space-y-3`}>
      <h3 id={`${id}-titulo`} className="text-sm font-semibold text-ink-100">Resolver el caso</h3>
      <div>
        <label htmlFor={`${id}-resolucion`} className="block text-xs text-ink-60 mb-1">
          Resolución (la ven solo quienes atienden)
        </label>
        <textarea id={`${id}-resolucion`} className={INP} value={resolucion} onChange={e => setResolucion(e.target.value)} />
      </div>
      <div>
        <label htmlFor={`${id}-mensaje`} className="block text-xs text-ink-60 mb-1">
          Mensaje a quien reportó (opcional)
        </label>
        <textarea id={`${id}-mensaje`} className={INP} value={mensaje} onChange={e => setMensaje(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      <div className="flex flex-col sm:flex-row sm:justify-end gap-2">
        <Button variante="terciario" onClick={() => { setAbierto(false); setError(null) }} disabled={isPending}
                className={`${BOTON} w-full sm:w-auto`}>
          Cancelar
        </Button>
        <Button type="submit" cargando={isPending} disabled={isPending} className={`${BOTON} w-full sm:w-auto`}>
          Resolver caso
        </Button>
      </div>
    </form>
  )
}

function Archivar({ casoId }: { casoId: string }) {
  const { error, isPending, correr } = useAccion(FALLO)
  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-60">Archivar cierra el caso del todo: ya no se podrá escribir ni subir documentos.</p>
      <Button variante="secundario" onClick={() => correr(() => archivarCaso(casoId))} cargando={isPending}
              disabled={isPending} className={`${BOTON} w-full sm:w-auto`}>
        Archivar
      </Button>
      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
    </div>
  )
}
