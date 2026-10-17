import { AlertCircle, UserX } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getLoMio, getMisPendientes, getPorResolver } from '@/lib/rrhh/pendientes-server'
import { PendientesView } from '@/components/rrhh/pendientes-view'
import { Migaja } from '@/components/migaja'

/**
 * Pendientes: lo que a la persona le toca resolver, lo que espera respuesta y lo último que pidió.
 * "Por resolver" se muestra también sin vínculo (la cuenta de servicio de RRHH resuelve sin ser
 * colaboradora). Si una de sus lecturas falla, el resto se muestra igual con un aviso genérico: los
 * mensajes de la base se quedan en el registro del servidor.
 */
export default async function PendientesPage() {
  const ctx = await requireRrhhPerms()
  const { email, alcance, ambito } = ctx
  const employeeId = await miColaboradorId(email)
  const [porResolver, mios, loMio] = await Promise.all([
    getPorResolver(ctx, employeeId),
    employeeId === null ? [] : getMisPendientes({ ambito, alcance }, employeeId, fechaEnHonduras()),
    employeeId === null ? [] : getLoMio(ctx, employeeId),
  ])

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <h1 className="text-title text-brand-100">Pendientes</h1>
      {porResolver.errores.length > 0 && (
        <p role="alert" className="flex items-start gap-2 bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 text-sm text-ink-100">
          <AlertCircle className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          No se pudo cargar todo lo que tenés por resolver: puede faltar algo en la lista. Volvé a intentarlo en un momento.
        </p>
      )}
      {employeeId === null && (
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
      )}
      <PendientesView porResolver={porResolver.items} mios={mios} loMio={loMio} />
    </div>
  )
}
