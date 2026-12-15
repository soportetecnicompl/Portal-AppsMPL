import Link from 'next/link'
import { AlertCircle, UserPlus, UserX } from 'lucide-react'
import { clasesBoton } from '@/components/ui/button'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { listarNotificacionesDe } from '@/lib/rrhh/notificaciones-server'
import { getLoMio, getMisPendientes, getPorResolver } from '@/lib/rrhh/pendientes-server'
import { puedeResolverTramites } from '@/lib/rrhh/permissions'
import { PendientesView } from '@/components/rrhh/pendientes-view'
import { AvisosPendientes } from '@/components/rrhh/avisos-pendientes'
import { contarAtrasadas } from '@/lib/rrhh/atrasadas-server'
import { AvisoAtrasadas } from '@/components/rrhh/aviso-atrasadas'

/**
 * Pendientes: lo que a la persona le toca resolver, lo que espera respuesta y lo último que pidió.
 * "Por resolver" solo aparece para quien puede resolver algo (aprobar, editar o resolver trámites), y
 * también sin vínculo (la cuenta de servicio de RRHH resuelve sin ser colaboradora). Lo propio solo
 * aparece con vínculo. Si una lectura falla, el resto se muestra igual con un aviso genérico: los
 * mensajes de la base se quedan en el registro del servidor.
 *
 * Los avisos (la lista de la campana) se repiten aquí SOLO bajo md: en el celular no hay campana.
 * Salen del correo y el ámbito de la sesión del guard; si la lectura falla, `null` (texto neutro).
 */
export default async function PendientesPage() {
  const ctx = await requireRrhhPerms()
  const { email, perms, alcance, ambito } = ctx
  const puedeResolver = perms.canApprove || perms.canEdit || puedeResolverTramites(perms.role)
  const employeeId = await miColaboradorId(email)
  let falloLoMio = false
  const [porResolver, mios, loMio, avisos, atrasadas] = await Promise.all([
    puedeResolver ? getPorResolver(ctx, employeeId) : null,
    employeeId === null ? null : getMisPendientes({ ambito, alcance }, employeeId, fechaEnHonduras()),
    employeeId === null
      ? []
      : getLoMio(ctx, employeeId).catch((e: unknown) => {
        console.error(`[pendientes] no se pudo leer lo último que pidió: ${e instanceof Error ? e.message : 'error desconocido'}`)
        falloLoMio = true
        return []
      }),
    listarNotificacionesDe(ambito, email, 20).catch((e: unknown) => {
      console.error(`[pendientes] no se pudieron leer los avisos: ${e instanceof Error ? e.message : 'error desconocido'}`)
      return null
    }),
    // Solo RRHH lleva las solicitudes atrasadas con la jefatura.
    perms.canEdit ? contarAtrasadas(ctx, fechaEnHonduras()) : null,
  ])
  const porResolverIncompleto = (porResolver?.errores.length ?? 0) > 0

  return (
    <div className="p-6 space-y-5">
      <h1 className="text-title text-brand-100">Pendientes</h1>
      <AvisoAtrasadas cantidad={atrasadas} />
      {/* El atajo que dejó pendiente la entrega 3. Mismo criterio que el alta: alcance total. */}
      {perms.canCreate && alcance.tipo === 'todos' && (
        <Link href="/portales/rrhh/colaboradores?nuevo=1" className={clasesBoton({ variante: 'secundario' })}>
          <UserPlus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Nuevo colaborador
        </Link>
      )}
      {(porResolverIncompleto || falloLoMio) && (
        <p role="alert" className="flex items-start gap-2 bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 text-sm text-ink-100">
          <AlertCircle className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          No se pudo cargar todo: puede faltar algo en la lista. Volvé a intentarlo en un momento.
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
      <PendientesView
        porResolver={porResolver?.items ?? null}
        porResolverIncompleto={porResolverIncompleto}
        mios={mios}
        loMio={loMio}
      />
      <AvisosPendientes avisos={avisos} />
    </div>
  )
}
