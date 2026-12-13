import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getMisEvaluaciones } from '@/lib/rrhh/evaluaciones/mis-evaluaciones-server'
import { MisEvaluacionesView } from '@/components/rrhh/evaluaciones/mis-evaluaciones-view'
import { Migaja } from '@/components/migaja'
import { UserX } from 'lucide-react'

/**
 * Autoservicio de las evaluaciones 360: lo que esta persona responde. Sirve a todos los roles con
 * fila en el padrón; la titularidad no es un permiso sino SER el evaluador de cada asignación, y la
 * lectura ya filtra por eso. Sin fila en el padrón se explica, no se muestra una pantalla en cero.
 */
export default async function MisEvaluacionesPage() {
  const { email } = await requireRrhhPerms()
  const datos = await getMisEvaluaciones(email)

  if (!datos.yo) {
    return (
      <div className="p-6 space-y-5">
        <Migaja />
        <h1 className="text-title text-brand-100">Mis evaluaciones</h1>
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <UserX className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">
            Tu usuario no está vinculado a un colaborador del padrón.
          </p>
          <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
            Administras Recursos Humanos con la cuenta <strong>{email}</strong>, que no tiene una fila
            propia en el padrón, así que no hay evaluaciones que responder aquí. El resto del módulo
            funciona igual.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <MisEvaluacionesView datos={datos} />
    </div>
  )
}
