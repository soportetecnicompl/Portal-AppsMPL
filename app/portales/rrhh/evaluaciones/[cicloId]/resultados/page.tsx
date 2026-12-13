import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeAdministrarEvaluaciones } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getLideresDelCiclo } from '@/lib/rrhh/evaluaciones/resultados-server'
import { ResultadosCicloView } from '@/components/rrhh/evaluaciones/resultados-ciclo-view'

/**
 * Resultados de liderazgo de un ciclo, para quien administra las evaluaciones: la lista de líderes
 * evaluados, cada uno con o sin resultados (nunca cuántas respuestas). Quien no administra va a su
 * primera pantalla ANTES de que se lea nada, ni los parámetros. El ámbito sale del guard; ciclo
 * inexistente o fuera del ámbito: 404.
 */
export default async function ResultadosDelCicloPage({ params }: { params: Promise<{ cicloId: string }> }) {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (!puedeAdministrarEvaluaciones(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const { cicloId } = await params
  const datos = await getLideresDelCiclo(ambito, cicloId)
  if (!datos) notFound()

  return (
    <div className="p-6 space-y-4">
      <Link href="/portales/rrhh/evaluaciones" className="text-sm text-brand-100 hover:underline">
        Volver a Evaluaciones
      </Link>
      <ResultadosCicloView datos={datos} rutaBase={`/portales/rrhh/evaluaciones/${datos.ciclo.id}/resultados`} />
    </div>
  )
}
