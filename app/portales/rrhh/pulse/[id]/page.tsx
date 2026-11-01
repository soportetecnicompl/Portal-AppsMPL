import { notFound, redirect } from 'next/navigation'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedeVerResultadosPulse } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { fechaEnHonduras } from '@/lib/fechas'
import { getResultadosRonda } from '@/lib/rrhh/pulse/resultados-server'
import { ResultadosPulseView } from '@/components/rrhh/pulse/resultados-pulse-view'
import { Migaja } from '@/components/migaja'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Los resultados de una ronda. El guard es propio (el layout no es una puerta) y va ANTES de leer
 * nada. La persona sale de la sesión (`miColaboradorId(email)`), nunca de la URL; del id de la ruta
 * solo se usa la ronda, validada como uuid. `getResultadosRonda` devuelve null para un id
 * inventado, un borrador, una ronda de otra empresa o un rol sin vista: todo eso es el mismo 404.
 */
export default async function ResultadosPulsePage({ params }: { params: Promise<{ id: string }> }) {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!puedeVerResultadosPulse(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))

  const { id } = await params
  if (!UUID.test(id)) notFound()

  const vista = await getResultadosRonda(
    { ambito, alcance, role: perms.role, hoy: fechaEnHonduras(), miEmployeeId: await miColaboradorId(email) },
    id,
  )
  if (!vista) notFound()

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <ResultadosPulseView vista={vista} />
    </div>
  )
}
