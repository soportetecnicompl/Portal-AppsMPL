import { fechaEnHonduras } from '@/lib/fechas'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getProceso } from '@/lib/rrhh/procesos-server'
import { asegurarTicketsDelDetalle } from '@/lib/rrhh/procesos-actions'
import { ProcesoDetalleView } from '@/components/rrhh/proceso-detalle-view'
import { CambiarFechaProceso } from '@/components/rrhh/cambiar-fecha-proceso'

export default async function ProcesoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { perms, alcance, ambito } = await requireRrhhPerms()
  const hoy = fechaEnHonduras()

  let proceso = await getProceso(alcance, ambito, id, hoy)
  // Un onboarding abierto con tareas de ticket sin ticket se completa al abrir el detalle (la
  // creación automática pudo fallar). Solo para quien puede abrir tickets; nunca rompe la página.
  if (
    proceso && perms.canTicket && proceso.tipo === 'onboarding' && proceso.estado === 'abierto' &&
    proceso.tareas.some(t => t.clase === 'ticket' && t.ticket_id === null)
  ) {
    await asegurarTicketsDelDetalle(id)
    proceso = await getProceso(alcance, ambito, id, hoy)
  }
  // notFound y no "sin permiso": para quien está fuera de su alcance, ese proceso no existe.
  // Distinguir "no existe" de "existe y no podés verlo" filtra información.
  if (!proceso) notFound()

  const esAlta = proceso.tipo === 'onboarding'

  return (
    <div className="p-6 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">
            {esAlta ? 'Onboarding' : 'Offboarding'} de {proceso.colaborador}
          </h1>
          <div className="text-sm text-ink-60 mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span>
              {proceso.fecha_objetivo
                ? `${esAlta ? 'Ingresa' : 'Sale'} el ${proceso.fecha_objetivo}`
                : `Sin fecha ${esAlta ? 'de ingreso' : 'de salida'}`}
            </span>
            <CambiarFechaProceso
              procesoId={proceso.id}
              fechaObjetivo={proceso.fecha_objetivo}
              puedeEditar={perms.canEdit}
              consolidado={ambito.tipo === 'varias'}
              cerrado={proceso.estadoReal === 'completado' || proceso.estadoReal === 'cancelado'}
              avisaAIt={esAlta && proceso.faltan.it > 0}
            />
            <span>
              {proceso.sede && `${proceso.sede} · `}
              {proceso.avance.completadas} de {proceso.avance.total} tareas
              {proceso.iniciado_por_email && ` · iniciado por ${proceso.iniciado_por_email}`}
            </span>
          </div>
        </div>
        <Link href={`/portales/rrhh/colaboradores/${proceso.employee_id}`}
              className="text-sm font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
          Ver su ficha
        </Link>
      </header>
      <ProcesoDetalleView
        proceso={proceso}
        puedeEditar={perms.canEdit}
        puedeAbrirTickets={perms.canTicket}
        consolidado={ambito.tipo === 'varias'}
        puedeVerContrato={perms.canSeeCompensation}
      />
    </div>
  )
}
