import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaboradores } from '@/lib/rrhh/queries'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { ColaboradoresView } from '@/components/rrhh/colaboradores-view'
import { Migaja } from '@/components/migaja'

export default async function ColaboradoresPage() {
  const { perms, alcance } = await requireRrhhPerms()

  const [colaboradores, departamentos] = await Promise.all([
    // El alcance decide a quién ve: un analista las 44 personas, una jefatura solo su equipo,
    // un colaborador solo a sí mismo.
    getColaboradores(alcance),
    getDepartamentos(),
  ])

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Colaboradores</h1>
        <p className="text-sm text-ink-60 mt-1">
          {colaboradores.length} {colaboradores.length === 1 ? 'persona' : 'personas'} ·{' '}
          {describirAlcance(alcance).toLowerCase()}
        </p>
      </header>
      <ColaboradoresView
        colaboradores={colaboradores}
        departamentos={departamentos}
        puedeVerCompensacion={perms.canSeeCompensation}
      />
    </div>
  )
}
