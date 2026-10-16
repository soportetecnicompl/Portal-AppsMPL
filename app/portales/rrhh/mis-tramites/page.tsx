import { redirect } from 'next/navigation'
import { UserX } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { puedePedirTramites } from '@/lib/rrhh/permissions'
import { destinoDePortada } from '@/lib/rrhh/portada'
import { getTiposPermisoEspecial } from '@/lib/rrhh/tramites/permiso-server'
import { getMisTramitesParaPantalla } from '@/lib/rrhh/tramites/tramites-server'
import { MisTramitesView } from '@/components/rrhh/tramites/mis-tramites-view'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Migaja } from '@/components/migaja'

/**
 * Mis trámites: lo que la persona pidió a RRHH. Guard propio (el layout no es la puerta): quien no
 * pide trámites (el auditor) va a su primera pantalla antes de leer nada, y esa pantalla nunca es
 * esta, así que no hay bucle. La persona sale de la sesión, nunca de la URL. A la vista solo llega
 * `aVisible`: ni el texto resuelto ni el sueldo. Los permisos especiales son los que RRHH cargó en las
 * políticas; sin ninguno (o si no se pudieron leer) la opción no aparece.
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
  // En paralelo con los trámites. Una política ilegible no tumba la pantalla: el permiso especial
  // simplemente no se ofrece (y la consola recibe solo el mensaje).
  const lecturaPermisos = getTiposPermisoEspecial().catch((e: unknown) => {
    console.error('Trámites: no se pudieron leer los permisos especiales:', e instanceof Error ? e.message : 'error desconocido')
    return []
  })
  // Ya pasa por `aVisible`: esta página nunca tiene en la mano una fila con `datos`.
  const { tramites, comentarios, adjuntos } = await getMisTramitesParaPantalla(ambito, employeeId)
  const permisos = await lecturaPermisos

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Mis trámites</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">Pide una constancia o escríbele a RRHH, y sigue cada pedido aquí.</p>
      </header>
      <MisTramitesView tramites={tramites} comentarios={comentarios} adjuntos={adjuntos}
                       miEmail={email} permisos={permisos} hoy={hoy} />
    </div>
  )
}
