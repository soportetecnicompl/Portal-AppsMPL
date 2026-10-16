import { redirect } from 'next/navigation'
import { UserX } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedePedirTramites } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getHilosYAdjuntos, getMisTramites } from '@/lib/rrhh/tramites/tramites-server'
import { aVisible } from '@/lib/rrhh/tramites/tipos'
import { MisTramitesView } from '@/components/rrhh/tramites/mis-tramites-view'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Migaja } from '@/components/migaja'

/**
 * Mis trámites: lo que la persona pidió a RRHH. Guard propio (el layout no es la puerta): quien no
 * pide trámites (el auditor) va a su primera pantalla antes de leer nada, y esa pantalla nunca es
 * esta, así que no hay bucle. La persona sale de la sesión, nunca de la URL. A la vista solo llega
 * `aVisible`: ni el texto resuelto ni el sueldo. Los permisos especiales llegan con la Task 17: hasta
 * entonces la lista va vacía y la opción no aparece.
 */
export default async function MisTramitesPage() {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!puedePedirTramites(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))
  const employeeId = await miColaboradorId(email)

  if (employeeId === null) {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <Migaja />
        <h1 className="text-title text-brand-100">Mis trámites</h1>
        <EstadoVacio icono={UserX} titulo="Tu usuario no está vinculado a un colaborador del padrón"
                     texto={`La cuenta ${email} no tiene una fila propia en el padrón, así que no puede pedir trámites. El resto del módulo funciona igual.`} />
      </div>
    )
  }

  const hoy = fechaEnHonduras()
  const filas = await getMisTramites(ambito, employeeId)
  const { comentarios, adjuntos } = await getHilosYAdjuntos(filas.map(t => t.id))

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Mis trámites</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">Pide una constancia o escríbele a RRHH, y sigue cada pedido aquí.</p>
      </header>
      <MisTramitesView tramites={filas.map(aVisible)} comentarios={comentarios} adjuntos={adjuntos}
                       miEmail={email} permisos={[]} hoy={hoy} />
    </div>
  )
}
