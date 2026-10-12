import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getAusenciasDelRango, getFeriados, getSolicitudes } from '@/lib/rrhh/solicitudes'
import { getColaboradores } from '@/lib/rrhh/queries'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { resumirSolapamiento, type ResumenSolapamiento } from '@/lib/rrhh/calendario'
import { getSaldo } from '@/lib/rrhh/saldo-server'
import { getComentariosDeSolicitudes } from '@/lib/rrhh/comentarios-server'
import { getPoliticaAnticipacion } from '@/lib/rrhh/politicas'
import { ETIQUETA_UNIDAD, primeraFechaValida } from '@/lib/rrhh/anticipacion'
import { SolicitudesView } from '@/components/rrhh/solicitudes-view'
import { Migaja } from '@/components/migaja'

export default async function VacacionesPage() {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const hoy = fechaEnHonduras()
  const anioActual = Number(hoy.slice(0, 4))

  const [solicitudes, colaboradores, feriados, politica] = await Promise.all([
    getSolicitudes(alcance),
    getColaboradores(ambito, alcance),
    getFeriados(),
    getPoliticaAnticipacion(),
  ])

  /*
    La anticipación mínima, resuelta ACÁ y no en el navegador. El formulario sólo necesita saber
    desde qué día se puede pedir y cómo decirlo; el cálculo depende de los feriados y de la fecha
    del servidor, y si lo hiciera el cliente, cambiar el reloj de la máquina correría la fecha.

    Es una ayuda para no equivocarse, no la barrera: la barrera está en `crearSolicitud`.
  */
  const anticipacion = politica.dias && politica.dias > 0
    ? {
        dias: politica.dias,
        unidad: ETIQUETA_UNIDAD[politica.unidad],
        primerDia: primeraFechaValida(hoy, politica, feriados.fechas),
      }
    : null

  // Los años que la pantalla va a necesitar y que no tienen feriados cargados. Se avisa arriba,
  // antes de que alguien apruebe con un conteo que sabemos incompleto.
  const aniosFaltantes = [anioActual, anioActual + 1].filter(a => !feriados.aniosConMoviles.has(a))

  // ── El solapamiento, calculado ACÁ para que esté a la vista al aprobar ──
  //
  // No es una validación: nada de esto puede impedir una aprobación (ver lib/rrhh/calendario.ts).
  // Es el número que evita aprobar tres vacaciones simultáneas en un equipo de cuatro sin saberlo.
  //
  // Una sola consulta para todas las pendientes: el rango va del `desde` más temprano al `hasta`
  // más tardío, y cada solicitud se resume sobre el mismo conjunto de filas. Pedir las ausencias
  // por solicitud serían N consultas para leer, en su mayoría, las mismas filas.
  // Los hilos de TODAS las solicitudes de la lista en UNA consulta. Pedirlos por fila serían 40
  // consultas para pintar una bandeja, y cargarlos al abrir cada hilo obligaría a una server action
  // por clic: son unos pocos KB de texto.
  const comentariosPorId = await getComentariosDeSolicitudes(solicitudes.map(s => s.id))
  const comentarios = Object.fromEntries(comentariosPorId)

  const pendientes = solicitudes.filter(s => s.estado === 'pendiente')
  const solapamientos: Record<string, ResumenSolapamiento> = {}
  if (pendientes.length > 0) {
    const desde = pendientes.reduce((m, s) => (s.desde < m ? s.desde : m), pendientes[0]!.desde)
    const hasta = pendientes.reduce((m, s) => (s.hasta > m ? s.hasta : m), pendientes[0]!.hasta)
    const ausencias = await getAusenciasDelRango(alcance, desde, hasta)
    const deptoDe = new Map(colaboradores.map(c => [c.id, c.departamento_id]))
    for (const s of pendientes) {
      solapamientos[s.id] = resumirSolapamiento(
        ausencias,
        { desde: s.desde, hasta: s.hasta },
        { excluir: s.employee_id, departamentoId: deptoDe.get(s.employee_id) ?? null },
      )
    }
  }

  // El saldo propio, solo cuando el alcance llega a UNA persona — o sea, el colaborador pidiendo
  // para sí mismo. Es el número que necesita antes de elegir las fechas, y con la lista de una
  // sola fila no hay ambigüedad sobre de quién es. Para una jefatura o para RRHH, que eligen a
  // quién, mostrar "tu saldo" sería el saldo de la persona equivocada.
  const unico = colaboradores.length === 1 ? colaboradores[0] : undefined
  const saldoPropio = unico ? (await getSaldo(ambito, alcance, unico.id, hoy))?.saldo.disponible ?? null : null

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
        <div className="flex items-center gap-4">
          <a href="/portales/rrhh/vacaciones/calendario"
             className="text-sm font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
            Calendario de ausencias
          </a>
          {perms.canEdit && (
            <a href="/portales/rrhh/vacaciones/carga"
               className="text-sm font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
              Carga inicial de saldos
            </a>
          )}
        </div>
      </header>
      <SolicitudesView
        solicitudes={solicitudes}
        colaboradores={colaboradores}
        aniosFaltantes={aniosFaltantes}
        solapamientos={solapamientos}
        saldoPropio={saldoPropio}
        miEmail={email}
        hoy={hoy}
        anticipacion={anticipacion}
        puedeAprobar={perms.canApprove}
        puedeCrear={perms.canCreate}
        puedeEditar={perms.canEdit}
        comentarios={comentarios}
      />
    </div>
  )
}
