import { ShieldAlert } from 'lucide-react'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getCatalogoNombres, getCatalogoTextos, getTareasFirmaChecklist } from '@/lib/rrhh/checklist-firmas-server'
import { ChecklistFirmas } from '@/components/rrhh/checklist-firmas'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Migaja } from '@/components/migaja'

const CLASE_ERROR = 'text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3'

/**
 * La checklist de firmas de los procesos de alta y baja. Solo `admin_rrhh`.
 *
 * ── El permiso lo comprueba ESTA página ──
 * Las lecturas no comprueban nada: antes de leer se mira el rol y, sin permiso, se muestra el motivo
 * y NO se lee nada de la base. Las acciones del editor vuelven a comprobar el rol en el servidor.
 */
export default async function ChecklistFirmasPage() {
  const { perms, empresas } = await requireRrhhPerms()

  if (perms.role !== 'admin_rrhh') {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <Migaja />
        <EstadoVacio
          icono={ShieldAlert}
          titulo="Solo el administrador de RRHH puede editar la checklist"
          texto="La checklist de firmas la edita quien administra Recursos Humanos. Si necesitas un cambio, pídeselo."
        />
      </div>
    )
  }

  const [tareas, catalogo, textos] = await Promise.all([
    getTareasFirmaChecklist(), getCatalogoNombres(empresas), getCatalogoTextos(empresas),
  ])

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Checklist de firmas</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">
          Los documentos que se piden firmar en cada proceso de alta y baja, y quién los gestiona.
        </p>
      </header>

      {!tareas.ok ? (
        <p className={CLASE_ERROR} role="alert">{tareas.error}</p>
      ) : !catalogo.ok ? (
        <p className={CLASE_ERROR} role="alert">{catalogo.error}</p>
      ) : !textos.ok ? (
        <p className={CLASE_ERROR} role="alert">{textos.error}</p>
      ) : (
        <ChecklistFirmas tareas={tareas.tareas} catalogo={catalogo.nombres} textos={textos.textos} />
      )}
    </div>
  )
}
