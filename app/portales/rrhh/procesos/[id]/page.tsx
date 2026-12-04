import { fechaEnHonduras } from '@/lib/fechas'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getProceso } from '@/lib/rrhh/procesos-server'
import { ProcesoDetalleView } from '@/components/rrhh/proceso-detalle-view'
import { Migaja } from '@/components/migaja'

export default async function ProcesoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { perms, alcance, ambito } = await requireRrhhPerms()
  const hoy = fechaEnHonduras()

  const proceso = await getProceso(alcance, ambito, id, hoy)
  // notFound y no "sin permiso": para quien está fuera de su alcance, ese proceso no existe.
  // Distinguir "no existe" de "existe y no podés verlo" filtra información.
  if (!proceso) notFound()

  const esAlta = proceso.tipo === 'onboarding'

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">
            {esAlta ? 'Onboarding' : 'Offboarding'} de {proceso.colaborador}
          </h1>
          <p className="text-sm text-ink-60 mt-1">
            {proceso.fecha_objetivo
              ? `${esAlta ? 'Ingresa' : 'Sale'} el ${proceso.fecha_objetivo}`
              : `Sin fecha ${esAlta ? 'de ingreso' : 'de salida'}`}
            {proceso.sede && ` · ${proceso.sede}`}
            {' · '}{proceso.avance.completadas} de {proceso.avance.total} tareas
            {proceso.iniciado_por_email && ` · iniciado por ${proceso.iniciado_por_email}`}
          </p>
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
      />
    </div>
  )
}
