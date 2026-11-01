import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { opcionesGuiadas } from '@/lib/rrhh/permisos-guiado/guiadas-actions'
import { NuevaSolicitudFlujo } from '@/components/rrhh/permisos/nueva-solicitud-flujo'
import { Migaja } from '@/components/migaja'
import { UserX } from 'lucide-react'

/**
 * Pedir vacaciones o un permiso, paso a paso. La persona es la de la sesión: esta pantalla no
 * lee ni muestra su nombre, y la acción que crea la solicitud tampoco recibe un id de persona.
 */
export default async function NuevaSolicitudPage() {
  const { email } = await requireRrhhPerms()

  // Sin fila en el padrón no hay a nombre de quién pedir: se dice, igual que en /mis-vacaciones.
  if ((await miColaboradorId(email)) === null) {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <Migaja />
        <h1 className="text-title text-brand-100">Nueva solicitud</h1>
        <div className="bg-ink-0 border border-brand-10 rounded-md p-6 sm:p-10 text-center">
          <UserX className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">
            Tu usuario no está vinculado a un colaborador del padrón.
          </p>
          <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
            Administras Recursos Humanos con la cuenta <strong>{email}</strong>, que no tiene una
            fila propia en el padrón, así que no puedes pedir vacaciones ni permisos desde aquí.
          </p>
        </div>
      </div>
    )
  }

  const opciones = await opcionesGuiadas()

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <h1 className="text-title text-brand-100">Nueva solicitud</h1>
      {opciones.ok ? (
        <NuevaSolicitudFlujo opciones={opciones} />
      ) : (
        // La acción solo devuelve textos fijos (sin permiso, sin ficha, sin opciones): se muestra
        // el suyo para que el motivo no se confunda con una falla de carga.
        <p role="alert" className="text-sm text-error-150">{opciones.error}</p>
      )}
    </div>
  )
}
