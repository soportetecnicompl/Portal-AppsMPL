import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getArchivosDeEmpresa } from '@/lib/rrhh/archivos-server'
import { ArchivosView } from '@/components/rrhh/archivos-view'
import { Migaja } from '@/components/migaja'

/**
 * Los archivos de la empresa: reglamento, políticas, formularios, material de inducción.
 *
 * Lo que cada quien ve lo decide la CARPETA, no su alcance sobre las personas — un archivo de
 * empresa no es de nadie. Quien administra RRHH ve además las carpetas desactivadas, para poder
 * reactivarlas.
 */
export default async function ArchivosPage() {
  const { perms, alcance } = await requireRrhhPerms()

  const puedeAdministrar = perms.canEdit && alcance.tipo === 'todos'
  const carpetas = await getArchivosDeEmpresa(alcance.tipo, {
    incluirInactivas: puedeAdministrar,
  })

  const cuantos = carpetas.reduce((n, c) => n + c.archivos.length, 0)

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Archivos de la empresa</h1>
        <p className="text-sm text-ink-60 mt-1">
          {cuantos} {cuantos === 1 ? 'archivo' : 'archivos'} en{' '}
          {carpetas.length} {carpetas.length === 1 ? 'carpeta' : 'carpetas'}
        </p>
      </header>
      <ArchivosView
        carpetas={carpetas}
        puedeAdministrar={puedeAdministrar}
        puedeEliminar={perms.canDelete && alcance.tipo === 'todos'}
      />
    </div>
  )
}
