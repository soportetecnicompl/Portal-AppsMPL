import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getResultadosDeMiLiderazgo } from '@/lib/rrhh/evaluaciones/resultados-server'
import { ResultadosLiderView } from '@/components/rrhh/evaluaciones/resultados-lider-view'

/**
 * «Lo que tu equipo opina de tu liderazgo»: los resultados anónimos de la persona de la sesión como
 * líder evaluada en un ciclo. De la URL solo sale el ciclo; el líder es SIEMPRE quien inició sesión
 * (`getResultadosDeMiLiderazgo` resuelve la persona por el correo), así que no hay forma de pedir los
 * de otra persona. Ciclo inexistente o de otra empresa: 404. Esta ruta no depende de ningún permiso
 * de administración: quien administra RRHH ve los suyos aquí, y los de los demás por su propia ruta.
 */
export default async function MiLiderazgoPage({ params }: { params: Promise<{ cicloId: string }> }) {
  const { email } = await requireRrhhPerms()
  const { cicloId } = await params
  const datos = await getResultadosDeMiLiderazgo(email, cicloId)
  if (!datos) notFound()

  return (
    <div className="p-6 space-y-4">
      <Link href="/portales/rrhh/mis-evaluaciones" className="text-sm text-brand-100 hover:underline">
        Volver a Mis evaluaciones
      </Link>
      <ResultadosLiderView datos={datos} titulo="Lo que tu equipo opina de tu liderazgo" />
    </div>
  )
}
