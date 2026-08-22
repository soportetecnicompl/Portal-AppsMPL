import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { getColaboradores } from '@/lib/rrhh/queries'
import { getIncapacidades } from '@/lib/rrhh/incapacidades-server'
import { IncapacidadesView } from '@/components/rrhh/incapacidades-view'
import { Migaja } from '@/components/migaja'

/**
 * Las incapacidades.
 *
 * El reparto entre patrono e IHSS se deriva en cada lectura del parámetro vigente A LA FECHA DE
 * INICIO de cada caso, no de una columna guardada. Hoy los parámetros están sembrados sin valor, así
 * que la pantalla dice qué falta cargar en vez de mostrar un reparto que no puede justificar.
 */
export default async function IncapacidadesPage({
  searchParams,
}: {
  searchParams: Promise<{ ver?: string }>
}) {
  const { perms, alcance } = await requireRrhhPerms()
  const { ver } = await searchParams

  // Por defecto solo las vigentes: las anuladas son historia y se piden.
  const soloRegistradas = ver !== 'todas'

  const [incapacidades, colaboradores] = await Promise.all([
    getIncapacidades(alcance, { soloRegistradas }),
    getColaboradores(alcance),
  ])

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">Incapacidades</h1>
          <p className="text-sm text-ink-60 mt-1">
            {incapacidades.length}{' '}
            {soloRegistradas
              ? incapacidades.length === 1 ? 'incapacidad vigente' : 'incapacidades vigentes'
              : incapacidades.length === 1 ? 'incapacidad en total' : 'incapacidades en total'}
            {' · '}{describirAlcance(alcance).toLowerCase()}
          </p>
        </div>
        <div className="flex gap-1 border border-brand-10 rounded-sm overflow-hidden">
          {([['', 'Vigentes'], ['todas', 'Todas']] as const).map(([v, l]) => (
            <a key={l} href={v ? `/portales/rrhh/incapacidades?ver=${v}` : '/portales/rrhh/incapacidades'}
               aria-current={(v === 'todas') === !soloRegistradas ? 'page' : undefined}
               className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                 (v === 'todas') === !soloRegistradas
                   ? 'bg-brand-10 text-brand-100' : 'text-ink-60 hover:text-ink-100'
               }`}>
              {l}
            </a>
          ))}
        </div>
      </header>

      <IncapacidadesView
        incapacidades={incapacidades}
        colaboradores={colaboradores.map(c => ({
          id: c.id,
          nombre: `${c.first_name} ${c.last_name}`.trim(),
        }))}
        puedeEditar={perms.canEdit}
      />
    </div>
  )
}
