import { UserX } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getMisPendientes } from '@/lib/rrhh/pendientes-server'
import { PendientesView } from '@/components/rrhh/pendientes-view'
import { Migaja } from '@/components/migaja'

/** Pendientes: lo que espera a la persona. En la Parte 3 se le suma "Por resolver". */
export default async function PendientesPage() {
  const { email, alcance, ambito } = await requireRrhhPerms()
  const employeeId = await miColaboradorId(email)

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <h1 className="text-title text-brand-100">Pendientes</h1>
      {employeeId === null ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <UserX className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">
            Tu usuario no está vinculado a un colaborador del padrón.
          </p>
          <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
            Entrás con la cuenta <strong>{email}</strong>, que no tiene fila propia en el padrón, así
            que no hay pendientes propios que mostrar acá.
          </p>
        </div>
      ) : (
        <PendientesView
          porResolver={null}
          loMio={[]}
          mios={await getMisPendientes({ ambito, alcance }, employeeId, fechaEnHonduras())}
        />
      )}
    </div>
  )
}
