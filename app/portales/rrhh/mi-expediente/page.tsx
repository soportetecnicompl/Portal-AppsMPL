import { redirect } from 'next/navigation'
import { UserX } from 'lucide-react'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { Migaja } from '@/components/migaja'

/**
 * "Mi expediente": la propia ficha, sin pasar por la lista.
 *
 * El colaborador entraba por "Colaboradores" y encontraba una lista de UNA fila —él— antes de
 * poder abrir su ficha. La lista no le decía nada que no supiera; era un rodeo. Esta ruta resuelve
 * el id y redirige, así que el menú puede tener un href estable sin conocer el id.
 *
 * No abre nada nuevo: /colaboradores/[id] ya comprueba el alcance con `getColaborador` y devuelve
 * notFound para quien no alcanza. Acá el id sale del CORREO de la sesión, así que sólo puede ser
 * el propio.
 */
export default async function MiExpedientePage() {
  const { email } = await requireRrhhPerms()
  const employeeId = await miColaboradorId(email)

  if (employeeId) redirect(`/portales/rrhh/colaboradores/${employeeId}`)

  // Sin fila en el padrón no hay expediente propio, y eso NO es un error: un contador externo o
  // una cuenta de servicio administra RRHH sin ser empleado. Se dice, en vez de mandar a una ficha
  // vacía o a un notFound que se leería como "tu expediente no existe".
  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <h1 className="text-title text-brand-100">Mi expediente</h1>
      <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
        <UserX className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
        <p className="text-sm text-ink-100 font-medium">
          Tu usuario no está vinculado a un colaborador del padrón.
        </p>
        <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
          Entrás con la cuenta <strong>{email}</strong>, que no tiene una fila propia en{' '}
          <code className="text-xs">employees</code> — así que no hay expediente que mostrar acá.
          Un administrador tiene que crear el colaborador con ese mismo correo.
        </p>
      </div>
    </div>
  )
}
