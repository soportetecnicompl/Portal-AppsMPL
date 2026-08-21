import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getFeriados, getSolicitudes } from '@/lib/rrhh/solicitudes'
import { getColaboradores } from '@/lib/rrhh/queries'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { SolicitudesView } from '@/components/rrhh/solicitudes-view'
import { Migaja } from '@/components/migaja'

export default async function VacacionesPage() {
  const { email, perms, alcance } = await requireRrhhPerms()
  const hoy = new Date().toISOString().slice(0, 10)
  const anioActual = Number(hoy.slice(0, 4))

  const [solicitudes, colaboradores, feriados] = await Promise.all([
    getSolicitudes(alcance),
    getColaboradores(alcance),
    getFeriados(),
  ])

  // Los años que la pantalla va a necesitar y que no tienen feriados cargados. Se avisa arriba,
  // antes de que alguien apruebe con un conteo que sabemos incompleto.
  const aniosFaltantes = [anioActual, anioActual + 1].filter(a => !feriados.anios.has(a))

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="text-title text-brand-100">Vacaciones y permisos</h1>
        <p className="text-sm text-ink-60 mt-1">
          {solicitudes.filter(s => s.estado === 'pendiente').length} pendientes de{' '}
          {solicitudes.length} en total · {describirAlcance(alcance).toLowerCase()}
        </p>
        </div>
        {perms.canEdit && (
          <a href="/portales/rrhh/vacaciones/carga"
             className="text-sm font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
            Carga inicial de saldos
          </a>
        )}
      </header>
      <SolicitudesView
        solicitudes={solicitudes}
        colaboradores={colaboradores}
        aniosFaltantes={aniosFaltantes}
        miEmail={email}
        hoy={hoy}
        puedeAprobar={perms.canApprove}
        puedeCrear={perms.canCreate}
        puedeEditar={perms.canEdit}
      />
    </div>
  )
}
