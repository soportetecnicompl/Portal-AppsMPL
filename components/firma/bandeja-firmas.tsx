'use client'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CircleCheck, Download, FileSignature, Info, Loader2, RefreshCw, TriangleAlert, Upload, XCircle } from 'lucide-react'
import {
  anularSolicitudFirma, crearUrlSubidaPlantilla, registrarPlantillaFirma, reenviarSolicitudFirma,
  urlDescargaFirmado,
} from '@/lib/firma/actions'
import { ETIQUETA_ESTADO, fechaHn } from '@/lib/firma/formato'
import type { FilaBandeja, PlantillaActiva } from '@/lib/firma/server'
import { estadoEfectivo, type EstadoSolicitud } from '@/lib/firma/solicitud'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'

const MAX_PDF = 10 * 1024 * 1024
const MOTIVO_CONSOLIDADO = 'Elige una empresa en la franja de arriba para reenviar, anular o subir plantillas.'

const COLOR_ESTADO: Record<EstadoSolicitud, string> = {
  pendiente: 'bg-info-10 text-info-150',
  firmada: 'bg-success-10 text-success-150',
  vencida: 'bg-warning-10 text-warning-150',
  anulada: 'bg-ink-10 text-ink-60',
}

interface Aviso { msg: string; ok: boolean }

interface Props {
  filas: FilaBandeja[]
  /** Las plantillas activas, o `null` si quien mira no tiene alcance sobre toda la empresa. */
  plantillas: PlantillaActiva[] | null
  /** Vista de varias empresas a la vez: ahí no se escribe nada. */
  consolidado: boolean
  /** Si la lectura de las plantillas falló. */
  errorPlantillas?: string
}

/**
 * La bandeja de firmas de RRHH: las solicitudes (estado efectivo, fechas, reenviar, anular, descargar
 * el firmado) y el panel de plantillas.
 *
 * Todo lo que se decide acá es presentación: los permisos, el ámbito y el alcance los comprueban la
 * página y las acciones del servidor. Cada acción puede lanzar (son llamadas a un endpoint), así que
 * todas van en try/catch y el error sale en un `role="alert"`.
 */
export function BandejaFirmas({ filas, plantillas, consolidado, errorPlantillas }: Props) {
  const router = useRouter()
  const [ocupada, setOcupada] = useState<string | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)

  async function correr(id: string, accion: () => Promise<{ ok: true; mensaje?: string; refrescar?: boolean } | { ok: false; error: string }>) {
    setOcupada(id)
    setAviso(null)
    try {
      const r = await accion()
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      if (r.mensaje) setAviso({ msg: r.mensaje, ok: true })
      if (r.refrescar !== false) router.refresh()
    } catch {
      setAviso({ msg: 'No se pudo completar la acción. Revisa tu conexión e inténtalo de nuevo.', ok: false })
    } finally {
      setOcupada(null)
    }
  }

  const reenviar = (f: FilaBandeja) => correr(f.id, async () => {
    const r = await reenviarSolicitudFirma(f.id)
    return r.ok ? { ok: true, mensaje: `Enlace nuevo enviado a ${r.enviadoA}` } : r
  })

  const anular = (f: FilaBandeja) => {
    if (!confirm(`¿Anular la solicitud de "${f.documento}" para ${f.empleado}? Su enlace dejará de servir.`)) return
    return correr(f.id, async () => {
      const r = await anularSolicitudFirma(f.id)
      return r.ok ? { ok: true, mensaje: 'Solicitud anulada' } : r
    })
  }

  const descargar = (f: FilaBandeja) => correr(f.id, async () => {
    const r = await urlDescargaFirmado(f.id)
    if (!r.ok) return r
    // location.assign y no window.open: tras un `await` el navegador (Safari/iOS, Firefox) ya no
    // considera el clic un gesto y bloquearía la ventana. La URL trae `download`, así que no sale de la página.
    window.location.assign(r.url)
    return { ok: true, refrescar: false }
  })

  return (
    <div className="space-y-6">
      {aviso && (
        <p className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role={aviso.ok ? 'status' : 'alert'}>
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </p>
      )}

      {consolidado && (
        <p className="flex items-start gap-2 text-sm text-info-150" role="note">
          <Info className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          {MOTIVO_CONSOLIDADO}
        </p>
      )}

      <section aria-label="Solicitudes de firma">
        {filas.length === 0 ? (
          <EstadoVacio
            icono={FileSignature}
            titulo="No hay solicitudes de firma"
            texto="Cuando una tarea de firma de un onboarding o una baja pida un documento, aparecerá aquí con su estado."
          />
        ) : (
          <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
            {filas.map(f => (
              <Solicitud key={f.id} fila={f} ocupada={ocupada === f.id} consolidado={consolidado}
                onReenviar={() => reenviar(f)} onAnular={() => anular(f)} onDescargar={() => descargar(f)} />
            ))}
          </ul>
        )}
      </section>

      <PanelPlantillas plantillas={plantillas} consolidado={consolidado} errorPlantillas={errorPlantillas}
        onListo={() => router.refresh()} />
    </div>
  )
}

function Solicitud({
  fila, ocupada, consolidado, onReenviar, onAnular, onDescargar,
}: {
  fila: FilaBandeja
  ocupada: boolean
  consolidado: boolean
  onReenviar: () => void
  onAnular: () => void
  onDescargar: () => void
}) {
  // El servidor ya manda el estado efectivo; se recalcula con el reloj de quien mira por si la
  // pantalla lleva rato abierta: una pendiente que caducó mientras tanto se ve vencida.
  const estado = estadoEfectivo({ estado: fila.estado, caduca_el: fila.caducaEl }, new Date())
  // Reenviar sirve a una pendiente (la anula y emite otra) y a una vencida; una anulada se anuló a
  // propósito y una firmada no se toca. Anular solo tiene sentido con el enlace todavía vivo.
  const puedeReenviar = estado === 'pendiente' || estado === 'vencida'
  const puedeAnular = estado === 'pendiente'

  return (
    <li className="px-4 py-3 flex flex-wrap items-start gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-medium text-ink-100">
          <Link href={`/portales/rrhh/colaboradores/${fila.employeeId}`}
                className="text-brand-100 hover:text-brand-hover underline decoration-brand-30">
            {fila.empleado || '—'}
          </Link>
        </p>
        <p className="text-sm text-ink-60 mt-0.5">
          {fila.documento} <span className="text-ink-40">· v{fila.version}</span>
        </p>
        <p className="text-xs text-ink-40 mt-0.5">
          Enviada el {fechaHn(fila.creadaEl)} por {fila.creadaPor || '—'}
          {estado === 'pendiente' && ` · vence el ${fechaHn(fila.caducaEl)}`}
          {estado === 'vencida' && ` · venció el ${fechaHn(fila.caducaEl)}`}
        </p>
      </div>

      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${COLOR_ESTADO[estado]}`}>
        {ETIQUETA_ESTADO[estado]}
      </span>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {puedeReenviar && (
          <Button variante="secundario" tamano="tactil" disabled={ocupada || consolidado}
            icono={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}
            cargando={ocupada} onClick={onReenviar}
            aria-label={`Reenviar la solicitud de ${fila.documento} a ${fila.empleado}`}>
            Reenviar
          </Button>
        )}
        {puedeAnular && (
          <Button variante="terciario" tamano="tactil" disabled={ocupada || consolidado}
            icono={<XCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}
            onClick={onAnular}
            aria-label={`Anular la solicitud de ${fila.documento} a ${fila.empleado}`}>
            Anular
          </Button>
        )}
        {estado === 'firmada' && (
          <Button variante="secundario" tamano="tactil" disabled={ocupada}
            icono={<Download className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}
            cargando={ocupada} onClick={onDescargar}
            aria-label={`Descargar firmado: ${fila.documento} de ${fila.empleado}`}>
            Descargar firmado
          </Button>
        )}
      </div>
    </li>
  )
}

function PanelPlantillas({
  plantillas, consolidado, errorPlantillas, onListo,
}: {
  plantillas: PlantillaActiva[] | null
  consolidado: boolean
  errorPlantillas?: string
  onListo: () => void
}) {
  const entrada = useRef<HTMLInputElement>(null)
  const [nombre, setNombre] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [aviso, setAviso] = useState<Aviso | null>(null)

  async function subir(e: React.FormEvent) {
    e.preventDefault()
    setAviso(null)
    const fallar = (msg: string) => setAviso({ msg, ok: false })
    const limpio = nombre.trim()
    if (!limpio) return fallar('Escribe el nombre de la plantilla.')
    if (!archivo) return fallar('Elige el archivo PDF de la plantilla.')
    if (archivo.type !== 'application/pdf' && !archivo.name.toLowerCase().endsWith('.pdf')) {
      return fallar('El archivo tiene que ser un PDF.')
    }
    if (archivo.size > MAX_PDF) return fallar('El PDF no puede pesar más de 10 MB.')

    setSubiendo(true)
    try {
      // Paso 1: el servidor decide la ruta y firma la subida. Paso 2: el archivo va directo al bucket
      // (no atraviesa el servidor de Next, que limita el cuerpo de una acción). Paso 3: el servidor
      // baja el objeto, lo revisa y lo registra.
      const preparado = await crearUrlSubidaPlantilla(limpio)
      if (!preparado.ok) return fallar(preparado.error)

      const respuesta = await fetch(preparado.url, {
        method: 'PUT',
        body: archivo,
        headers: { 'content-type': 'application/pdf' },
      })
      if (!respuesta.ok) return fallar(`No se pudo subir el archivo (${respuesta.status})`)

      const registrada = await registrarPlantillaFirma(limpio, preparado.path)
      if (!registrada.ok) return fallar(registrada.error)

      setAviso({
        msg: `Plantilla "${limpio}" guardada como versión ${registrada.version}.${registrada.aviso ? ` ${registrada.aviso}` : ''}`,
        ok: true,
      })
      setNombre('')
      setArchivo(null)
      if (entrada.current) entrada.current.value = ''
      onListo()
    } catch {
      fallar('No se pudo subir la plantilla. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setSubiendo(false)
    }
  }

  return (
    <section aria-label="Plantillas de firma" className="bg-ink-0 border border-brand-10 rounded-md">
      <header className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">Plantillas</h2>
        <p className="text-xs text-ink-40 mt-0.5">
          Los PDF que se piden firmar. Subir uno con un nombre que ya existe crea una versión nueva; las
          solicitudes ya enviadas conservan la versión que se pidió.
        </p>
      </header>

      {plantillas === null ? (
        <p className="px-4 py-4 text-sm text-ink-60 flex items-start gap-2" role="note">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-info-150" strokeWidth={2} aria-hidden />
          Administrar las plantillas requiere alcance sobre toda la empresa. Pídele a Recursos Humanos que
          suba o cambie una plantilla.
        </p>
      ) : (
        <>
          {errorPlantillas && (
            <p className="px-4 py-3 text-sm text-error-150 flex items-start gap-2" role="alert">
              <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
              {errorPlantillas}
            </p>
          )}
          {plantillas.length === 0 && !errorPlantillas ? (
            <p className="px-4 py-4 text-sm text-ink-60">Todavía no hay plantillas activas. Sube la primera abajo.</p>
          ) : (
            <ul className="divide-y divide-brand-10">
              {plantillas.map(p => (
                <li key={p.id} className="px-4 py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-sm text-ink-100 font-medium">{p.nombre}</span>
                  <span className="text-xs text-ink-60">
                    Versión {p.version} · subida el {fechaHn(p.creadaEl)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={subir} className="px-4 py-4 border-t border-brand-10 grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-ink-60">
              Nombre de la plantilla
              <input type="text" value={nombre} maxLength={120} onChange={e => setNombre(e.target.value)}
                disabled={subiendo || consolidado}
                className="mt-1 w-full min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 font-normal outline-none focus:border-brand" />
            </label>
            <label className="block text-xs font-semibold text-ink-60">
              Archivo PDF
              <input ref={entrada} type="file" accept="application/pdf"
                disabled={subiendo || consolidado}
                onChange={e => setArchivo(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full min-h-11 md:min-h-0 text-sm text-ink-100 font-normal" />
            </label>
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
              <Button type="submit" tamano="tactil" disabled={subiendo || consolidado}
                icono={subiendo ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                                : <Upload className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
                {subiendo ? 'Subiendo…' : 'Subir plantilla'}
              </Button>
              {consolidado && <span className="text-xs text-ink-60">{MOTIVO_CONSOLIDADO}</span>}
            </div>
            {aviso && (
              <p className={`sm:col-span-2 flex items-start gap-1.5 text-xs ${aviso.ok ? 'text-success-150' : 'text-error-150'}`}
                role={aviso.ok ? 'status' : 'alert'}>
                {aviso.ok ? <CircleCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                          : <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
                {aviso.msg}
              </p>
            )}
          </form>
        </>
      )}
    </section>
  )
}
