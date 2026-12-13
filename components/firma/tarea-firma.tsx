'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Info, Mail, RefreshCw, TriangleAlert } from 'lucide-react'
import { crearSolicitudFirma, reenviarSolicitudFirma } from '@/lib/firma/actions'
import { fechaHn, motivoReemisionBloqueada } from '@/lib/firma/formato'
import type { UltimaSolicitud } from '@/lib/firma/server'
import { estadoEfectivo } from '@/lib/firma/solicitud'
import { tareaTieneDocumento } from '@/lib/rrhh/checklist-firmas'
import type { TareaResuelta } from '@/lib/rrhh/procesos'
import { Button } from '@/components/ui/button'

interface Props {
  tarea: Pick<TareaResuelta, 'id' | 'titulo' | 'estado'> & {
    plantilla_firma_id?: string | null
    plantilla_firma_nombre?: string | null
    plantilla_firma_tipo?: string | null
    plantilla_firma_codigo?: string | null
  }
  employeeId: string
  /** La solicitud MÁS RECIENTE de la tarea, o `undefined` si nunca se pidió. */
  solicitud: UltimaSolicitud | undefined
  puedeEditar: boolean
  /** Vista de varias empresas a la vez: ahí no se escribe nada. */
  consolidado: boolean
}

/**
 * El control de una tarea de clase `firma`: se cierra cuando la persona firma, no con una casilla.
 *
 * Dice en qué va la solicitud más reciente y, si ya no hay un enlace vivo (vencida, anulada o nunca
 * pedida), ofrece «Reemitir». Una vencida se REENVÍA (mismo documento y versión que se pidió); una
 * anulada o ausente se CREA de nuevo desde la plantilla de la tarea (el servidor pide la versión
 * activa de ese nombre). Cada acción puede lanzar: va en try/catch y el error sale en un `alert`.
 */
export function TareaFirma({ tarea, employeeId, solicitud, puedeEditar, consolidado }: Props) {
  const router = useRouter()
  const [enCurso, setEnCurso] = useState(false)
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)

  // Una pendiente que caducó mientras la pantalla seguía abierta se ve vencida.
  const estado = solicitud
    ? estadoEfectivo({ estado: solicitud.estado, caduca_el: solicitud.caducaEl }, new Date())
    : null
  const hecha = tarea.estado === 'completada'
  const pendiente = !hecha && estado === 'pendiente'
  const necesitaReemitir = !hecha && (estado === null || estado === 'vencida' || estado === 'anulada')
  // Un enlace vivo también se puede reenviar: la solicitud pudo crearse y el correo no salir.
  const puedeAccionar = necesitaReemitir || pendiente
  // Reenviar solo sirve con una solicitud a la que reenviar (vencida); lo demás crea una nueva y
  // necesita el documento de la tarea.
  const reenvia = (estado === 'vencida' || estado === 'pendiente') && solicitud !== undefined
  const sinDocumento = puedeAccionar && !reenvia && !tareaTieneDocumento(tarea)
  const motivo = puedeAccionar
    ? motivoReemisionBloqueada({ puedeEditar, consolidado })
    : null

  async function reemitir() {
    setEnCurso(true)
    setAviso(null)
    try {
      const r = reenvia
        ? await reenviarSolicitudFirma(solicitud!.id)
        : await crearSolicitudFirma(employeeId, tarea.plantilla_firma_id ?? '', tarea.id)
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: `Enlace de firma enviado a ${r.enviadoA}`, ok: true })
      router.refresh()
    } catch {
      setAviso({ msg: 'No se pudo reemitir la firma. Revisa tu conexión e inténtalo de nuevo.', ok: false })
    } finally {
      setEnCurso(false)
    }
  }

  let linea: string
  if (hecha) linea = `Firmado el ${fechaHn(solicitud?.firmadoEl)}`
  else if (estado === 'pendiente') linea = `Solicitud pendiente de firma, vence el ${fechaHn(solicitud!.caducaEl)}`
  else if (estado === 'vencida') linea = `El enlace venció el ${fechaHn(solicitud!.caducaEl)} sin que firmaran`
  else if (estado === 'anulada') linea = 'La solicitud se anuló: hay que reemitirla'
  else linea = 'Todavía no se pidió la firma'

  return (
    <div className="mt-1.5 space-y-1.5">
      <p className={`flex items-center gap-1.5 text-xs ${hecha ? 'text-success-150' : 'text-ink-60'}`}>
        {hecha
          ? <CircleCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          : <Mail className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />}
        {linea}
      </p>

      {puedeAccionar && (motivo || sinDocumento) && (
        <p className="flex items-center gap-1.5 text-xs text-info-150" role="note">
          <Info className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {motivo ?? 'La tarea no tiene un documento asignado: revisa la plantilla de tareas.'}
        </p>
      )}

      {puedeAccionar && (puedeEditar || consolidado) && (
        <Button variante="secundario" tamano="tactil"
          disabled={consolidado || sinDocumento}
          cargando={enCurso}
          icono={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}
          onClick={reemitir}
          aria-label={`${pendiente ? 'Reenviar el enlace de' : 'Reemitir'} la firma de "${tarea.titulo}"`}>
          {pendiente ? 'Reenviar enlace' : 'Reemitir'}
        </Button>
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
