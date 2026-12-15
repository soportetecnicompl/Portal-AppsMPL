import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { getColaboradores } from '@/lib/rrhh/queries'
import { getIncapacidades } from '@/lib/rrhh/incapacidades-server'
import { getComentariosDeIncapacidades } from '@/lib/rrhh/comentarios-server'
import { IncapacidadesView } from '@/components/rrhh/incapacidades-view'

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
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const { ver } = await searchParams

  // Por defecto sólo las vigentes: las anuladas son historia y se piden. "Vigentes" son DOS
  // estados —la reportada que espera confirmación y la registrada—, no uno: filtrar por
  // 'registrada' escondía justamente lo que hay que atender.
  const soloVigentes = ver !== 'todas'

  const [incapacidades, colaboradores] = await Promise.all([
    getIncapacidades(ambito, alcance, { soloVigentes }),
    getColaboradores(ambito, alcance),
  ])

  // Quién ES quien mira. Con alcance 'propio' se sabría del alcance, pero también hace falta para
  // una jefatura o para RRHH: cualquiera puede tener su propia incapacidad en esta lista.
  const miEmployeeId = await miColaboradorId(email)

  // Los hilos de toda la lista en UNA consulta, por el mismo motivo que en la bandeja de
  // vacaciones: pedirlos por fila serían N consultas para pintar una pantalla.
  const comentarios = Object.fromEntries(
    await getComentariosDeIncapacidades(ambito, incapacidades.map(i => i.id)),
  )

  return (
    <div className="p-6 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">Incapacidades</h1>
          <p className="text-sm text-ink-60 mt-1">
            {incapacidades.length}{' '}
            {soloVigentes
              ? incapacidades.length === 1 ? 'incapacidad vigente' : 'incapacidades vigentes'
              : incapacidades.length === 1 ? 'incapacidad en total' : 'incapacidades en total'}
            {' · '}{describirAlcance(alcance).toLowerCase()}
          </p>
        </div>
        <div className="flex gap-1 border border-brand-10 rounded-sm overflow-hidden">
          {([['', 'Vigentes'], ['todas', 'Todas']] as const).map(([v, l]) => (
            <a key={l} href={v ? `/portales/rrhh/incapacidades?ver=${v}` : '/portales/rrhh/incapacidades'}
               aria-current={(v === 'todas') === !soloVigentes ? 'page' : undefined}
               className={`inline-flex items-center min-h-11 md:min-h-0 px-4 md:px-3 py-1.5 text-sm md:text-xs font-medium transition-colors ${
                 (v === 'todas') === !soloVigentes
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
        // Cualquiera que no administre RRHH pero SEA una persona del padrón —colaborador, jefatura,
        // auditor— avisa de la suya. Antes solo el alcance 'propio' lo ofrecía y una jefatura no podía
        // reportar su propia incapacidad. La acción resuelve el employee_id del correo de la sesión, así
        // que este flag decide si se OFRECE el formulario, no a quién puede afectar. Las de otras
        // personas solo las registra RRHH (`puedeEditar`).
        puedeReportar={perms.canCreate && !perms.canEdit && miEmployeeId !== null}
        sinEmpresaActiva={ambito.tipo === 'varias'}
        miEmail={email}
        miEmployeeId={miEmployeeId}
        comentarios={comentarios}
      />
    </div>
  )
}
