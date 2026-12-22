import { ShieldAlert } from 'lucide-react'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getPlantillaCompleta, getPlantillasFirmaActivas } from '@/lib/rrhh/plantilla-proceso-actions'
import { PlantillaProcesoEditor } from '@/components/rrhh/plantilla-proceso-editor'
import { EstadoVacio } from '@/components/ui/estado-vacio'

/**
 * Los pasos de los procesos de ingreso y salida (la plantilla de `rrhh_plantilla_tareas`).
 *
 * El permiso lo comprueba ESTA página, igual que las acciones: solo quien puede editar (`canEdit`).
 * Sin permiso se muestra el motivo y NO se lee nada de la base. La plantilla es global (la tabla no
 * tiene empresa), así que el consolidado no la bloquea.
 */
export default async function PlantillasProcesoPage({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string }>
}) {
  const { perms } = await requireRrhhPerms()
  if (!perms.canEdit) {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <EstadoVacio
          icono={ShieldAlert}
          titulo="No tienes permiso para cambiar los pasos de los procesos"
          texto="Los pasos los edita quien administra Recursos Humanos. Si necesitas cambiarlos, pídele acceso."
        />
      </div>
    )
  }

  const { tipo: pedido } = await searchParams
  const tipo = pedido === 'offboarding' ? 'offboarding' : 'onboarding'
  const [tareas, plantillasFirma] = await Promise.all([getPlantillaCompleta(tipo), getPlantillasFirmaActivas()])

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <header>
        <h1 className="text-title text-brand-100">Pasos de los procesos</h1>
      </header>
      <PlantillaProcesoEditor tipo={tipo} tareas={tareas} plantillasFirma={plantillasFirma} />
    </div>
  )
}
