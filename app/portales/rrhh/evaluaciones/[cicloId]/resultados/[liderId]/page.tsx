import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeAdministrarEvaluaciones } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getResultadosDeLiderParaRrhh } from '@/lib/rrhh/evaluaciones/resultados-server'
import { ResultadosLiderView } from '@/components/rrhh/evaluaciones/resultados-lider-view'

/**
 * Los resultados anónimos de un líder en un ciclo, para quien administra las evaluaciones: la misma
 * vista que ve el propio líder. Quien no administra va a su primera pantalla ANTES de que se lea nada,
 * ni los parámetros. El ámbito sale del guard; ciclo fuera del ámbito o líder ajeno: 404.
 */
export default async function ResultadosDeLiderPage({ params }: { params: Promise<{ cicloId: string; liderId: string }> }) {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (!puedeAdministrarEvaluaciones(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const { cicloId, liderId } = await params
  const datos = await getResultadosDeLiderParaRrhh(ambito, cicloId, liderId)
  if (!datos) notFound()

  return (
    <div className="p-6 space-y-4">
      <Link href={`/portales/rrhh/evaluaciones/${datos.ciclo.id}/resultados`} className="text-sm text-brand-100 hover:underline">
        Volver a los líderes del ciclo
      </Link>
      <ResultadosLiderView datos={datos} />
    </div>
  )
}
