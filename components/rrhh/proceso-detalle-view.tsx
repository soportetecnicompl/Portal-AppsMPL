'use client'
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Ban, CircleCheck, CircleDashed, CircleHelp, Database, Info, Lock, Ticket, TriangleAlert, Undo2,
} from 'lucide-react'
import type { ProcesoDetalle } from '@/lib/rrhh/procesos-server'
import type { Carril, EstadoTarea, TareaResuelta } from '@/lib/rrhh/procesos'
import {
  cancelarProceso, cerrarProceso, completarTarea, desmarcarTarea, materializarTickets,
} from '@/lib/rrhh/procesos-actions'
import { Button } from '@/components/ui/button'
import { TareaSubida } from '@/components/rrhh/tarea-subida'
import { TareaFirma } from '@/components/firma/tarea-firma'
import type { UltimaSolicitud } from '@/lib/firma/server'

const CARRIL_META: Record<Carril, { titulo: string; nota: string }> = {
  rrhh: { titulo: 'Carril de Recursos Humanos', nota: 'Contrato, seguridad social, expediente' },
  it:   { titulo: 'Carril de IT',               nota: 'Correo, accesos, equipo y licencias' },
}

const ESTADO_TAREA: Record<EstadoTarea, { chip: string; texto: string }> = {
  completada:     { chip: 'text-success-150', texto: 'Hecha' },
  pendiente:      { chip: 'text-ink-40',      texto: 'Pendiente' },
  no_comprobable: { chip: 'text-warning-150', texto: 'No comprobable' },
}

interface Props {
  proceso: ProcesoDetalle
  puedeEditar: boolean
  puedeAbrirTickets: boolean
  /** Vista de varias empresas a la vez: ahí no se sube nada. */
  consolidado: boolean
  /** Quien mira puede ver la pestaña Contrato de la ficha (permiso de compensación). */
  puedeVerContrato: boolean
}

/**
 * El detalle de un proceso: los dos carriles, y por qué se puede o no cerrar.
 *
 * Cada tarea dice **cómo se comprueba**, no solo si está hecha. Es la diferencia entre una
 * checklist y un semáforo en el que se puede confiar: una tarea derivada muestra contra qué se
 * midió, una de ticket enlaza a su ticket, y solo la declarativa tiene un botón.
 */
export function ProcesoDetalleView({ proceso, puedeEditar, puedeAbrirTickets, consolidado, puedeVerContrato }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [cancelando, setCancelando] = useState(false)
  const [motivo, setMotivo] = useState('')

  const cerrado = proceso.estado === 'completado' || proceso.estado === 'cancelado'

  function correr(accion: () => Promise<{ ok: true } | { ok: false; error: string }>, exito: string) {
    setAviso(null)
    startTransition(async () => {
      const r = await accion()
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso({ msg: exito, ok: true })
      setCancelando(false)
      setMotivo('')
      router.refresh()
    })
  }

  /**
   * Abrir los tickets tiene su propio manejador y no usa `correr` porque su resultado trae algo
   * más que ok/error: si la copia a Recursos Humanos no salió, hay que DECIRLO sin llamar fallida
   * a una operación que sí funcionó. Los tickets están abiertos; lo que faltó es el aviso.
   */
  function abrirTickets() {
    setAviso(null)
    startTransition(async () => {
      const r = await materializarTickets(proceso.id)
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setAviso(r.avisoRrhh
        ? {
            msg: `Tickets abiertos en la cola de IT. La copia a Recursos Humanos no salió: ` +
              `${r.avisoRrhh}`,
            ok: false,
          }
        : { msg: 'Tickets abiertos en la cola de IT, con copia a Recursos Humanos', ok: true })
      router.refresh()
    })
  }

  const sinTicket = proceso.tareas.filter(t => t.clase === 'ticket' && t.ticket_id === null)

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

      {/*
        ── El panel de bloqueos ──
        Es lo que pide §4.3 del spec: la lista exacta de qué falta devolver, con el valor de compra
        al lado. Y es lo que el Incremento 5 va a leer antes de dejar cerrar una liquidación.
      */}
      {proceso.bloqueos.length > 0 && (
        <section className="bg-warning-10 border border-warning-150/25 rounded-md overflow-hidden">
          <header className="px-4 py-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-warning-150/25">
            <h2 className="text-sm font-semibold text-warning-200 flex items-center gap-1.5">
              <Lock className="w-4 h-4" strokeWidth={2} aria-hidden />
              Esta baja no se puede cerrar
            </h2>
            <span className="text-sm text-warning-200 font-semibold tabular-nums">
              L {proceso.montoBloqueado.toLocaleString('es-HN')} retenidos
            </span>
          </header>
          <div className="divide-y divide-warning-150/20">
            {proceso.bloqueos.map(b => (
              <div key={b.clave} className="px-4 py-3">
                <p className="text-sm text-ink-100 font-medium">
                  {b.titulo}
                  <span className="text-ink-60 font-normal"> — {b.motivo}</span>
                  {b.monto > 0 && (
                    <span className="text-warning-150 font-semibold tabular-nums">
                      {' · L '}{b.monto.toLocaleString('es-HN')}
                    </span>
                  )}
                </p>
                {b.detalle.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {b.detalle.map(d => (
                      <li key={d} className="text-xs text-ink-60">· {d}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
          {/*
            La salida al equipo que no va a volver. No es un botón de excepción: es retirar el
            activo del inventario con su motivo, que queda registrado en IT Manager con nombre y
            fecha. Deja de bloquear porque dejó de existir, no porque alguien lo desmarcó.
          */}
          <p className="px-4 py-3 text-xs text-ink-60 leading-relaxed border-t border-warning-150/25">
            Ningún permiso salta este bloqueo. Si un equipo se extravió o se robó, se{' '}
            <Link href="/portales/it-manager/assets"
                  className="text-brand-100 hover:text-brand-hover underline decoration-brand-30">
              retira del inventario
            </Link>{' '}
            con su motivo: así deja de contar acá porque dejó de existir, y queda el registro de
            quién lo dio de baja y cuándo.
          </p>
        </section>
      )}

      {proceso.avance.noComprobables > 0 && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <CircleHelp className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            Hay <strong className="text-warning-200">{proceso.avance.noComprobables}</strong>{' '}
            {proceso.avance.noComprobables === 1 ? 'tarea' : 'tareas'} que el sistema no sabe
            comprobar. Es un problema de la plantilla de tareas, no de trabajo pendiente: el proceso
            no va a poder cerrarse hasta arreglarlo.
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {(['rrhh', 'it'] as const).map(carril => {
          const tareas = proceso.tareas.filter(t => t.carril === carril)
          const av = proceso.avance.porCarril[carril]
          return (
            <section key={carril} className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
              <header className="px-4 py-3 border-b border-brand-10">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">
                    {CARRIL_META[carril].titulo}
                  </h2>
                  <span className="text-xs text-ink-60 tabular-nums">
                    {av.completadas}/{av.total}
                  </span>
                </div>
                <p className="text-xs text-ink-40 mt-0.5">{CARRIL_META[carril].nota}</p>
                <span className="block mt-2 h-1.5 rounded-full bg-brand-10 overflow-hidden" aria-hidden>
                  <span className={`block h-full rounded-full ${
                    av.porcentaje === 100 ? 'bg-success-150' : 'bg-brand-60'
                  }`} style={{ width: `${av.porcentaje}%` }} />
                </span>
              </header>

              {carril === 'it' && sinTicket.length > 0 && puedeAbrirTickets && !cerrado && (
                <div className="px-4 py-3 border-b border-brand-10 bg-info-10/40 flex flex-wrap items-center gap-2">
                  <p className="text-xs text-ink-60 flex-1 leading-relaxed">
                    {sinTicket.length === 1
                      ? 'Una tarea de este carril no tiene ticket todavía.'
                      : `${sinTicket.length} tareas de este carril no tienen ticket todavía.`}{' '}
                    {proceso.tipo === 'onboarding'
                      ? 'Se crean solos al iniciar el onboarding; si no salieron, vuelve a intentarlo. '
                      : ''}
                    Al abrirlos, IT los ve en su cola de siempre con la fecha objetivo escrita
                    {proceso.tipo === 'onboarding' && ', y Recursos Humanos recibe copia'}.
                  </p>
                  <Button tamano="sm"
                    disabled={isPending}
                    onClick={abrirTickets}
                  >
                    <Ticket className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden />
                    {proceso.tipo === 'onboarding' ? 'Reintentar crear' : 'Abrir'}{' '}
                    {sinTicket.length === 1 ? 'el ticket' : 'los tickets'}
                  </Button>
                </div>
              )}

              {tareas.length === 0 ? (
                <p className="px-4 py-8 text-sm text-ink-60 text-center">Sin tareas en este carril.</p>
              ) : (
                <ul className="divide-y divide-brand-10">
                  {tareas.map(t => (
                    <Tarea
                      key={t.id}
                      tarea={t}
                      cerrado={cerrado}
                      puedeEditar={puedeEditar}
                      employeeId={proceso.employee_id}
                      puedeVerContrato={puedeVerContrato}
                      consolidado={consolidado}
                      solicitudFirma={proceso.solicitudesFirma[t.id]}
                      isPending={isPending}
                      onMarcar={() => correr(() => completarTarea(t.id), `"${t.titulo}" marcada`)}
                      onDesmarcar={() => correr(() => desmarcarTarea(t.id), `"${t.titulo}" desmarcada`)}
                    />
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>

      {/*
        La leyenda de las tres clases. No es decoración: la primera pregunta que va a aparecer es
        "¿por qué esta tarea no tiene botón?".
      */}
      <div className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-60 mb-2">
          Cómo se cierra cada tarea
        </p>
        <ul className="grid gap-2 sm:grid-cols-3 text-xs text-ink-60">
          <li className="flex items-start gap-1.5">
            <Database className="w-3.5 h-3.5 text-info-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            <span>
              <strong className="text-ink-100">Contra el inventario.</strong> No se marca a mano: se
              cierra sola cuando el equipo o la licencia lo reflejan.
            </span>
          </li>
          <li className="flex items-start gap-1.5">
            <Ticket className="w-3.5 h-3.5 text-brand-60 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            <span>
              <strong className="text-ink-100">Con un ticket.</strong> Se cierra cuando IT lo
              resuelve. Si lo reabren, la tarea vuelve a estar pendiente.
            </span>
          </li>
          <li className="flex items-start gap-1.5">
            <CircleCheck className="w-3.5 h-3.5 text-success-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
            <span>
              <strong className="text-ink-100">A mano.</strong> Alguien la marca y queda con su
              nombre. Es la única clase en que se confía en una casilla.
            </span>
          </li>
        </ul>
      </div>

      {puedeEditar && !cerrado && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            disabled={isPending || !proceso.cierre.ok}
            title={proceso.cierre.ok ? undefined : proceso.cierre.error}
            onClick={() => correr(() => cerrarProceso(proceso.id), 'Proceso cerrado')}
            className="min-h-11 md:min-h-0 px-4 py-2 rounded-sm bg-success-150 text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30 flex items-center gap-1.5"
          >
            <CircleCheck className="w-4 h-4" strokeWidth={2.5} aria-hidden />
            {proceso.tipo === 'onboarding' ? 'Cerrar el onboarding' : 'Cerrar la baja'}
          </button>

          {/*
            El motivo por el que el botón está apagado, en texto. Un botón deshabilitado sin
            explicación es la forma más rápida de que alguien crea que el sistema está roto.
          */}
          {!proceso.cierre.ok && (
            <p className="text-xs text-ink-60 flex-1 min-w-[14rem] leading-relaxed">
              {proceso.cierre.error}
            </p>
          )}

          {!cancelando ? (
            <button onClick={() => setCancelando(true)}
                    className="min-h-11 md:min-h-0 px-3 py-2 text-sm text-ink-60 hover:text-error-150 flex items-center gap-1.5">
              <Ban className="w-4 h-4" strokeWidth={2} aria-hidden /> Cancelar el proceso
            </button>
          ) : (
            <span className="flex flex-wrap items-center gap-2 w-full">
              <input
                className="px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand flex-1 min-w-[14rem]"
                placeholder="Motivo de la cancelación (la contratación no se concretó, etc.)"
                value={motivo}
                onChange={e => setMotivo(e.target.value)}
              />
              <button
                disabled={isPending || !motivo.trim()}
                onClick={() => correr(() => cancelarProceso(proceso.id, motivo), 'Proceso cancelado')}
                className="min-h-11 md:min-h-0 px-3 py-2 rounded-sm bg-error-150 text-ink-0 text-sm font-semibold disabled:bg-coral-60 disabled:text-coral-30"
              >
                Cancelar el proceso
              </button>
              <button onClick={() => { setCancelando(false); setMotivo('') }}
                      className="min-h-11 md:min-h-0 px-3 py-2 text-sm text-ink-60 hover:text-ink-100">
                Volver
              </button>
            </span>
          )}
        </div>
      )}

      {proceso.estado === 'cancelado' && proceso.notas && (
        <p className="text-sm text-ink-60 bg-ink-10 rounded-sm px-4 py-3 flex items-start gap-2">
          <Info className="w-4 h-4 text-ink-40 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          {proceso.notas}
        </p>
      )}
    </div>
  )
}

function Tarea({
  tarea, cerrado, puedeEditar, employeeId, puedeVerContrato, consolidado, solicitudFirma, isPending, onMarcar, onDesmarcar,
}: {
  tarea: TareaResuelta & { ticket_numero?: number | null }
  cerrado: boolean
  puedeEditar: boolean
  employeeId: string
  puedeVerContrato: boolean
  consolidado: boolean
  solicitudFirma: UltimaSolicitud | undefined
  isPending: boolean
  onMarcar: () => void
  onDesmarcar: () => void
}) {
  const meta = ESTADO_TAREA[tarea.estado]
  const Icono = tarea.estado === 'completada' ? CircleCheck
    : tarea.estado === 'no_comprobable' ? CircleHelp
    : CircleDashed

  return (
    <li className="px-4 py-3 flex items-start gap-2.5">
      <Icono className={`w-4 h-4 shrink-0 mt-0.5 ${meta.chip}`} strokeWidth={2} aria-hidden />

      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink-100">
          {tarea.titulo}
          {!tarea.obligatoria && (
            <span className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-ink-10 text-ink-40">
              opcional
            </span>
          )}
          {tarea.bloquea_cierre && (
            <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-warning-10 text-warning-150">
              bloquea el cierre
            </span>
          )}
        </span>
        {/* Cómo se comprobó, en palabras. Es lo que distingue esto de una checklist. */}
        <span className="block text-xs text-ink-60 mt-0.5">{tarea.comprobacion}</span>
        {tarea.ticket_id && tarea.ticket_numero !== null && tarea.ticket_numero !== undefined && (
          <Link href="/portales/it-manager/tickets"
                className="inline-flex items-center gap-1 text-xs text-brand-100 hover:text-brand-hover mt-0.5">
            <Ticket className="w-3 h-3" strokeWidth={2} aria-hidden />
            Ticket #{tarea.ticket_numero}
          </Link>
        )}
        {/* El contrato firmado se comprueba contra el contrato vigente: el enlace lleva a su pestaña. */}
        {tarea.clase === 'derivada' && tarea.clave === 'contrato_firmado'
          && tarea.estado !== 'completada' && !cerrado && puedeVerContrato && (
          <Link href={`/portales/rrhh/colaboradores/${employeeId}?pestania=contrato`}
                className="inline-flex items-center gap-1 text-xs text-brand-100 hover:text-brand-hover mt-0.5 min-h-11 md:min-h-0">
            Ir a su contrato
          </Link>
        )}
        {/* Se cierra subiendo el documento: no hay casilla. Con el proceso cerrado no se sube más. */}
        {tarea.clase === 'subida' && !(cerrado && tarea.estado !== 'completada') && (
          <TareaSubida tarea={tarea} employeeId={employeeId}
            puedeEditar={puedeEditar && !cerrado} consolidado={consolidado} />
        )}
        {/* Se cierra cuando la persona firma el enlace del correo: el estado de la solicitud y «Reemitir». */}
        {tarea.clase === 'firma' && !(cerrado && tarea.estado !== 'completada') && (
          <TareaFirma tarea={tarea} employeeId={employeeId} solicitud={solicitudFirma}
            puedeEditar={puedeEditar && !cerrado} consolidado={consolidado} />
        )}
      </span>

      {/*
        El botón existe SOLO para las declarativas. Las otras dos clases no lo tienen, y su línea de
        comprobación dice por qué — es la respuesta a "¿por qué no puedo marcar esta?".
      */}
      {tarea.clase === 'declarativa' && puedeEditar && !cerrado && (
        tarea.estado === 'completada' ? (
          <button disabled={isPending} onClick={onDesmarcar}
                  className="p-1.5 rounded-sm text-ink-40 hover:text-ink-100 hover:bg-ink-10 transition-colors shrink-0"
                  aria-label={`Desmarcar "${tarea.titulo}"`} title="Desmarcar">
            <Undo2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          </button>
        ) : (
          <button disabled={isPending} onClick={onMarcar}
                  className="px-2.5 py-1 rounded-sm border border-brand-20 text-brand-100 hover:bg-brand-10 text-xs font-semibold transition-colors shrink-0"
                  aria-label={`Marcar "${tarea.titulo}" como hecha`}>
            Marcar
          </button>
        )
      )}
    </li>
  )
}
