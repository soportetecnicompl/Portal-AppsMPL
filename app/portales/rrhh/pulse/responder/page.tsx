import { UserX } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getRondasPendientes } from '@/lib/rrhh/pulse/pulse-server'
import { paraResponder } from '@/lib/rrhh/pulse/respuesta'
import { ResponderPulseView } from '@/components/rrhh/pulse/responder-pulse-view'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Migaja } from '@/components/migaja'

/**
 * Responder el Pulse. Cualquier rol con vínculo en el padrón puede estar acá: lo que decide qué
 * encuestas ve es su destino, no su permiso. La persona sale de la sesión; la página no lee nada de
 * la URL. El guard es propio: el layout no es una puerta.
 */
export default async function ResponderPulsePage() {
  const { email, ambito } = await requireRrhhPerms()
  const employeeId = await miColaboradorId(email)

  if (employeeId === null) {
    return (
      <div className="p-6 space-y-5">
        <Migaja />
        <h1 className="text-title text-brand-100">Encuesta Pulse</h1>
        <EstadoVacio
          icono={UserX}
          titulo="Tu usuario no está vinculado a un colaborador del padrón."
          texto="Las encuestas Pulse se responden como colaborador; esta cuenta no tiene fila propia en el padrón."
        />
      </div>
    )
  }

  const pendientes = await getRondasPendientes(ambito, employeeId, fechaEnHonduras())

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Encuesta Pulse</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">
          Unas pocas preguntas sobre cómo estás en tu trabajo. Responde con franqueza: nadie ve tu respuesta con tu nombre.
        </p>
      </header>
      <ResponderPulseView encuestas={pendientes.map(paraResponder)} />
    </div>
  )
}
