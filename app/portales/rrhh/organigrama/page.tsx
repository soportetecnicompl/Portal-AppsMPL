import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getPadronOrganigrama } from '@/lib/rrhh/organigrama-server'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { OrganigramaView } from '@/components/rrhh/organigrama-view'
import { Migaja } from '@/components/migaja'

export default async function OrganigramaPage() {
  const { perms, alcance } = await requireRrhhPerms()
  const padron = await getPadronOrganigrama(alcance)

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Organigrama</h1>
        <p className="text-sm text-ink-60 mt-1">
          {padron.length} {padron.length === 1 ? 'persona' : 'personas'} ·{' '}
          {describirAlcance(alcance).toLowerCase()}
        </p>
      </header>
      <OrganigramaView
        padron={padron}
        // La fecha la calcula el servidor: la antigüedad no puede depender del reloj del navegador.
        hoy={new Date().toISOString().slice(0, 10)}
        puedeEditar={perms.canEdit}
      />
    </div>
  )
}
