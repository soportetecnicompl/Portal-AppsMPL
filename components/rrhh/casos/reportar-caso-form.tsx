'use client'
import { useId, useRef, useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Paperclip, X } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { TIPOS_PERMITIDOS, validarDocumento } from '@/lib/rrhh/documentos'
import { crearUrlAdjuntoCaso, descartarSubidasCaso, reportarCaso } from '@/lib/rrhh/casos/casos-actions'
import { primerError, reporteSchemaPara } from '@/lib/rrhh/casos/esquemas'
import { MAX_ADJUNTOS, RUTA_CASOS, TIPO_CASO_META, TIPOS_CASO, UMBRAL_ANONIMO, type TipoCaso } from '@/lib/rrhh/casos/tipos'
import { Button, clasesBoton } from '@/components/ui/button'
import { CodigoGenerado } from './codigo-generado'

const INP = 'w-full min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 bg-page text-base md:text-sm text-ink-100 outline-none focus:border-brand transition-colors'
const ETIQUETA = 'block text-xs text-ink-60 mb-1'
const LEYENDA = 'text-sm font-medium text-ink-100 mb-2'
// Tarjeta de opción: el `label` entero es el blanco táctil (44 px en el celular).
const TARJETA = 'flex items-start gap-2 min-h-11 md:min-h-0 rounded-md border border-brand-10 bg-ink-0 px-3 py-2.5 text-sm cursor-pointer has-[:checked]:border-brand has-[:checked]:bg-brand-10 transition-colors'
const BOTON_TACTIL = 'min-h-11 md:min-h-0'
// El mismo texto genérico que da la acción cuando algo falla: no se inventa uno que diga más.
const FALLO = 'No se pudo registrar el caso, inténtalo de nuevo'
const MAX_ADJUNTOS_MSG = `Puedes adjuntar hasta ${MAX_ADJUNTOS} archivos`

type Modo = 'con_nombre' | 'anonimo'
type Involucrado = { employeeId: string } | { nombreLibre: string }
type Subido = { path: string; nombre: string; tipoMime: string; bytes: number }
type Resultado =
  | { modo: 'anonimo'; codigo: string; aviso: string | null }
  | { modo: 'con_nombre'; id: string; aviso: string }

/**
 * El reporte de un caso, pensado para el celular. Las reglas las vuelve a aplicar el servidor
 * (`reportarCaso`); aquí se validan con el MISMO esquema antes de tocar el bucket, para no subir
 * archivos de un reporte que se va a rechazar.
 *
 * Con nombre o anónimo no tiene valor inicial: hay que elegir. Sin `anonimoPermitido` solo se ofrece
 * con nombre y se dice por qué.
 *
 * ── Adjuntos ──
 * Cada archivo va del navegador al bucket: `crearUrlAdjuntoCaso` da la URL firmada y el PUT lleva SOLO
 * los bytes y el content-type (sin FormData ni metadata). Cada envío vuelve a pedir URL y a subir: un
 * path nunca se reutiliza entre envíos. Si un archivo no sube (o algo lanza antes de reportar), se
 * avisa, no se reporta y lo que ya subió ese envío se descarta con `descartarSubidasCaso`: el caso no
 * se crea sin un archivo que la persona eligió. Una vez llamado `reportarCaso`, lo subido para un
 * reporte que no se crea lo borra la acción. En anónimo se advierte de lo que un archivo puede decir
 * de quien lo sube.
 *
 * ── El código ──
 * El código de un anónimo llega en la respuesta y se muestra UNA vez en esta misma pantalla
 * (`CodigoGenerado`): solo vive en el estado de React; nunca va a la URL, al almacenamiento del
 * navegador ni a un registro. Con nombre se navega a su caso.
 *
 * Un error se muestra tal cual lo devuelve la acción y deja todo lo escrito en su lugar.
 */
export function ReportarCasoForm({ anonimoPermitido, personas }: {
  anonimoPermitido: boolean
  personas: { id: string; nombre: string }[]
}) {
  const id = useId()
  const router = useRouter()
  const hoy = fechaEnHonduras()
  const [tipo, setTipo] = useState<TipoCaso | null>(null)
  const [descripcion, setDescripcion] = useState('')
  const [fechaHechos, setFechaHechos] = useState('')
  const [involucrados, setInvolucrados] = useState<Involucrado[]>([])
  const [elegida, setElegida] = useState('')
  const [nombreLibre, setNombreLibre] = useState('')
  const [archivos, setArchivos] = useState<File[]>([])
  const [modo, setModo] = useState<Modo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [isPending, startTransition] = useTransition()
  const enCurso = useRef(false)
  const inputArchivos = useRef<HTMLInputElement>(null)

  const nombreDe = (i: Involucrado) =>
    'employeeId' in i ? (personas.find(p => p.id === i.employeeId)?.nombre ?? '') : i.nombreLibre
  const disponibles = personas.filter(p => !involucrados.some(i => 'employeeId' in i && i.employeeId === p.id))

  function agregarPersona() {
    if (!elegida) return
    setInvolucrados(v => [...v, { employeeId: elegida }])
    setElegida('')
  }

  function agregarNombre() {
    const n = nombreLibre.trim()
    if (!n) return
    setInvolucrados(v => [...v, { nombreLibre: n }])
    setNombreLibre('')
  }

  function elegirArchivos(lista: FileList | null) {
    const nuevos = Array.from(lista ?? [])
    if (inputArchivos.current) inputArchivos.current.value = ''
    for (const f of nuevos) {
      const v = validarDocumento(f.name, f.type, f.size)
      if (!v.ok) { setError(v.error); return }
    }
    const juntos = [...archivos, ...nuevos]
    setError(juntos.length > MAX_ADJUNTOS ? MAX_ADJUNTOS_MSG : null)
    setArchivos(juntos.slice(0, MAX_ADJUNTOS))
  }

  async function subir(f: File) {
    const u = await crearUrlAdjuntoCaso(f.name, f.type, f.size)
    if (!u.ok) return u
    const put = await fetch(u.url, { method: 'PUT', body: f, headers: { 'content-type': f.type } })
    if (!put.ok) {
      return { ok: false as const, error: `No se pudo subir el archivo ${f.name}. Revisa tu conexión e inténtalo de nuevo: lo que escribiste sigue aquí.` }
    }
    return { ok: true as const, adjunto: { path: u.path, nombre: f.name, tipoMime: f.type, bytes: f.size } }
  }

  /** Lo subido de un envío que no llegó a reportar no queda en el bucket. Sin lo subido, o si falla, no hay nada más que hacer. */
  async function descartar(subidos: readonly Subido[]) {
    if (subidos.length === 0) return
    await descartarSubidasCaso(subidos.map(s => s.path)).catch(() => null)
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (enCurso.current) return
    enCurso.current = true
    setError(null)
    startTransition(async () => {
      // Lo subido en ESTE envío y si ya se llamó a `reportarCaso` (desde ahí, descartar es cosa de la acción).
      const subidos: Subido[] = []
      let reportando = false
      try {
        const entrada = {
          tipo: tipo ?? undefined,
          descripcion,
          fechaHechos: fechaHechos || null,
          involucrados,
          anonimo: modo === null ? undefined : modo === 'anonimo',
        }
        // Antes de tocar el bucket: un reporte que el servidor va a rechazar no sube nada.
        const p = reporteSchemaPara(hoy).safeParse({ ...entrada, adjuntos: [] })
        if (!p.success) { setError(primerError(p)); return }

        // Cada envío pide URLs nuevas: nunca se reutiliza un path de un envío anterior.
        for (const f of archivos) {
          const s = await subir(f)
          if (!s.ok) {
            setError(s.error)
            await descartar(subidos)
            return
          }
          subidos.push(s.adjunto)
        }

        reportando = true
        const r = await reportarCaso({ ...entrada, adjuntos: subidos })
        if (!r.ok) { setError(r.error); return }
        if (r.modo === 'anonimo') {
          setResultado({ modo: 'anonimo', codigo: r.codigo, aviso: r.avisoAdjuntos ?? null })
        } else if (r.avisoAdjuntos) {
          setResultado({ modo: 'con_nombre', id: r.id, aviso: r.avisoAdjuntos })
        } else {
          router.push(`${RUTA_CASOS}/mis/${r.id}`)
        }
      } catch {
        setError(FALLO)
        if (!reportando) await descartar(subidos)
      } finally {
        enCurso.current = false
      }
    })
  }

  if (resultado?.modo === 'anonimo') {
    return (
      <div className="space-y-4">
        {resultado.aviso && <p role="alert" className="text-sm text-error-150">{resultado.aviso}</p>}
        <CodigoGenerado codigo={resultado.codigo} />
      </div>
    )
  }
  if (resultado?.modo === 'con_nombre') {
    return (
      <div className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
        <p role="alert" className="text-sm text-error-150">{resultado.aviso}</p>
        <Link href={`${RUTA_CASOS}/mis/${resultado.id}`}
              className={clasesBoton({ className: `${BOTON_TACTIL} w-full sm:w-auto` })}>
          Ver mi caso
        </Link>
      </div>
    )
  }

  return (
    <form aria-label="Reportar un caso" onSubmit={enviar} noValidate autoComplete="off" className="space-y-5">
      <fieldset disabled={isPending}>
        <legend className={LEYENDA}>¿Qué quieres reportar?</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {TIPOS_CASO.map(t => (
            <label key={t} className={TARJETA}>
              <input type="radio" name={`${id}-tipo`} value={t} checked={tipo === t} onChange={() => setTipo(t)} className="mt-1 shrink-0" />
              <span className="text-ink-100">{TIPO_CASO_META[t].label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor={`${id}-descripcion`} className={ETIQUETA}>¿Qué pasó?</label>
        <textarea id={`${id}-descripcion`} className={`${INP} min-h-32`} value={descripcion} maxLength={5000}
                  onChange={e => setDescripcion(e.target.value)} />
        <p className="text-xs text-ink-60 mt-1">Cuéntalo con tus palabras: qué pasó, dónde y quién estaba.</p>
      </div>

      <div>
        <label htmlFor={`${id}-fecha`} className={ETIQUETA}>¿Cuándo pasó? (opcional)</label>
        <input id={`${id}-fecha`} type="date" className={INP} value={fechaHechos} max={hoy}
               onChange={e => setFechaHechos(e.target.value)} />
      </div>

      <fieldset disabled={isPending} className="space-y-3">
        <legend className={LEYENDA}>¿A quién involucra? (opcional)</legend>
        {involucrados.length > 0 && (
          <ul aria-label="Personas involucradas" className="space-y-2">
            {involucrados.map((i, n) => {
              const nombre = nombreDe(i)
              return (
                <li key={'employeeId' in i ? i.employeeId : `libre-${n}`} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 break-words text-ink-100">{nombre}</span>
                  <Button tamano="tactil" variante="terciario" icono={<X className="w-3.5 h-3.5" aria-hidden />}
                          aria-label={`Quitar a ${nombre}`}
                          onClick={() => setInvolucrados(v => v.filter((_, k) => k !== n))}>
                    Quitar
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
        {personas.length > 0 && (
          <div>
            <label htmlFor={`${id}-persona`} className={ETIQUETA}>Una persona de tu empresa</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <select id={`${id}-persona`} className={INP} value={elegida} onChange={e => setElegida(e.target.value)}>
                <option value="">Elige a una persona</option>
                {disponibles.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
              <Button tamano="tactil" variante="secundario" className="shrink-0" disabled={!elegida} onClick={agregarPersona}>
                Agregar persona
              </Button>
            </div>
          </div>
        )}
        <div>
          <label htmlFor={`${id}-nombre-libre`} className={ETIQUETA}>O escribe su nombre (si no está en la lista)</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input id={`${id}-nombre-libre`} className={INP} value={nombreLibre} maxLength={120}
                   onChange={e => setNombreLibre(e.target.value)} />
            <Button tamano="tactil" variante="secundario" className="shrink-0" disabled={!nombreLibre.trim()} onClick={agregarNombre}>
              Agregar nombre
            </Button>
          </div>
        </div>
      </fieldset>

      <div>
        <label htmlFor={`${id}-adjuntos`} className={ETIQUETA}>
          Adjuntos (opcional, hasta {MAX_ADJUNTOS} PDF o imágenes de hasta 10 MB)
        </label>
        <input id={`${id}-adjuntos`} ref={inputArchivos} type="file" multiple accept={TIPOS_PERMITIDOS.join(',')}
               disabled={isPending || archivos.length >= MAX_ADJUNTOS}
               className="block w-full text-sm text-ink-60" onChange={e => elegirArchivos(e.target.files)} />
        {archivos.length > 0 && (
          <ul aria-label="Archivos adjuntos" className="mt-2 space-y-2">
            {archivos.map((f, n) => (
              <li key={`${f.name}-${n}`} className="flex flex-wrap items-center gap-2 text-xs text-ink-60">
                <Paperclip className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
                <span className="flex-1 min-w-0 break-all text-ink-100">{f.name}</span>
                <Button tamano="tactil" variante="terciario" icono={<X className="w-3.5 h-3.5" aria-hidden />}
                        aria-label={`Quitar ${f.name}`} disabled={isPending}
                        onClick={() => setArchivos(v => v.filter((_, k) => k !== n))}>
                  Quitar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset disabled={isPending} className="space-y-2">
        <legend className={LEYENDA}>¿Cómo quieres reportarlo?</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className={TARJETA}>
            <input type="radio" name={`${id}-modo`} value="con_nombre" checked={modo === 'con_nombre'}
                   onChange={() => setModo('con_nombre')} className="mt-1 shrink-0" />
            <span className="text-ink-100">Con mi nombre</span>
          </label>
          {anonimoPermitido && (
            <label className={TARJETA}>
              <input type="radio" name={`${id}-modo`} value="anonimo" checked={modo === 'anonimo'}
                     onChange={() => setModo('anonimo')} className="mt-1 shrink-0" />
              <span className="text-ink-100">Anónimo</span>
            </label>
          )}
        </div>
        {!anonimoPermitido && (
          <p className="text-xs text-ink-60">
            En tu empresa todavía no se puede reportar de forma anónima: hace falta un mínimo de {UMBRAL_ANONIMO} personas
            para que nadie pueda deducir quién hizo el reporte.
          </p>
        )}
        {modo === 'anonimo' && (
          <div className="text-sm text-ink-100 border border-brand-10 rounded-sm p-2.5 space-y-1.5">
            <p>Recursos Humanos no sabrá quién eres. Te daremos un código para seguir el caso: es la única forma de verlo.</p>
            <p className="text-xs text-ink-60">
              Como pasa con cualquier envío por internet, al enviar quedan la hora y la dirección de internet (IP) de tu
              conexión en los registros técnicos del servicio. El portal no se los muestra a Recursos Humanos, pero quien
              administra esos servicios podría verlos.
            </p>
          </div>
        )}
        {modo === 'anonimo' && archivos.length > 0 && (
          <div className="flex items-start gap-2 text-xs text-warning-150 bg-warning-150/10 rounded-sm p-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
            <p>Un archivo puede llevar datos que te identifiquen (nombre del autor, ubicación de una foto). Revísalo antes de subirlo.</p>
          </div>
        )}
      </fieldset>

      {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
      <div className="flex justify-end">
        <Button tamano="md" type="submit" className={`${BOTON_TACTIL} w-full sm:w-auto`} cargando={isPending} disabled={isPending}>
          Enviar a Recursos Humanos
        </Button>
      </div>
    </form>
  )
}
