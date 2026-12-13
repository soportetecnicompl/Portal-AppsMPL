import { notFound } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getRecibida } from '@/lib/rrhh/evaluaciones/recibida-server'
import { RecibidaView } from '@/components/rrhh/evaluaciones/recibida-view'

/**
 * «Tu evaluación»: lo que el líder envió sobre la persona de la sesión. La titularidad es SER el
 * evaluado: `getRecibida` devuelve `null` si no existe, no es de esta persona o no está enviada, y no
 * se distingue entre esos casos. `requireRrhhPerms` solo aporta el correo de la sesión.
 */
export default async function RecibidaPage({ params }: { params: Promise<{ asignacionId: string }> }) {
  const { email } = await requireRrhhPerms()
  const { asignacionId } = await params
  const datos = await getRecibida(email, asignacionId)
  if (!datos) notFound()

  return (
    <div className="p-6">
      <RecibidaView datos={datos} />
    </div>
  )
}
