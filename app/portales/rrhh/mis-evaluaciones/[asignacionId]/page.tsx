import { notFound } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getCuestionario } from '@/lib/rrhh/evaluaciones/mis-evaluaciones-server'
import { CuestionarioView } from '@/components/rrhh/evaluaciones/cuestionario-view'

/**
 * El cuestionario de UNA asignación propia (responder, leer lo enviado o editarlo). La titularidad es
 * SER el evaluador: `getCuestionario` devuelve `null` si no existe, no es de esta persona o es de otra
 * empresa, y no se distingue entre esos casos. Solo se pasan a la vista datos de esa asignación.
 */
export default async function CuestionarioPage({ params }: { params: Promise<{ asignacionId: string }> }) {
  const { email } = await requireRrhhPerms()
  const { asignacionId } = await params
  const datos = await getCuestionario(email, asignacionId)
  if (!datos) notFound()

  return (
    <div className="p-6">
      <CuestionarioView datos={datos} />
    </div>
  )
}
