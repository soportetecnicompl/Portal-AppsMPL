import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaboradores } from '@/lib/rrhh/queries'
import { getDepartamentos, getPuestos } from '@/lib/rrhh/catalogos'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { ColaboradoresView } from '@/components/rrhh/colaboradores-view'
import { AltaColaborador } from '@/components/rrhh/alta-colaborador'

export default async function ColaboradoresPage({
  searchParams,
}: {
  searchParams?: Promise<{ nuevo?: string }>
}) {
  const { nuevo } = (await searchParams) ?? {}
  const { perms, alcance, ambito, empresas } = await requireRrhhPerms()
  const hoy = fechaEnHonduras()

  // El alta ya no PREGUNTA la empresa: la decide el ámbito (§8.1 del diseño). Acá solo se resuelve
  // su nombre para mostrarlo. En el consolidado no hay una: `null`, y el formulario lo dice.
  const empresaActiva = ambito.tipo === 'una'
    ? empresas.find(e => e.id === ambito.empresaId)?.nombre ?? null
    : null

  // Dar de alta incorpora a alguien al padrón de toda la empresa, así que exige alcance 'todos'
  // igual que la acción. Una jefatura tiene canCreate para registrar solicitudes de su equipo
  // (Incremento 2), no para contratar: mostrarle el formulario sería ofrecerle un botón que la
  // acción va a rechazar.
  const puedeDarDeAlta = perms.canCreate && alcance.tipo === 'todos'

  const [colaboradores, departamentos, puestos] = await Promise.all([
    // El ámbito y el alcance deciden a quién ve: un analista las 44 personas de su empresa, una
    // jefatura solo su equipo, un colaborador solo a sí mismo.
    getColaboradores(ambito, alcance),
    getDepartamentos(ambito),
    // `false`: el alta no necesita la banda salarial, así que no se pide. Lo que no se pide,
    // no viaja — ni al servidor de render ni al navegador.
    puedeDarDeAlta ? getPuestos(ambito, false) : Promise.resolve([]),
  ])

  return (
    <div className="p-6 space-y-5">
      <header>
        <h1 className="text-title text-brand-100">Colaboradores</h1>
        <p className="text-sm text-ink-60 mt-1">
          {colaboradores.length} {colaboradores.length === 1 ? 'persona' : 'personas'} ·{' '}
          {describirAlcance(alcance).toLowerCase()}
        </p>
      </header>
      {puedeDarDeAlta && (
        <AltaColaborador
          empresaActiva={empresaActiva}
          departamentos={departamentos}
          puestos={puestos}
          jefaturas={colaboradores.map(c => ({
            id: c.id, first_name: c.first_name, last_name: c.last_name,
          }))}
          hoy={hoy}
          abiertoInicial={nuevo === '1'}
        />
      )}
      <ColaboradoresView
        colaboradores={colaboradores}
        departamentos={departamentos}
        puedeVerCompensacion={perms.canSeeCompensation}
      />
    </div>
  )
}
