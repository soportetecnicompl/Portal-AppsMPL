import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getAusenciasDelRango, getFeriados, getSolicitudes } from '@/lib/rrhh/solicitudes'
import { getColaboradores } from '@/lib/rrhh/queries'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { resumirSolapamiento, type ResumenSolapamiento } from '@/lib/rrhh/calendario'
import { getSaldoParaPantalla } from '@/lib/rrhh/saldo-pantalla'
import { getComentariosDeSolicitudes } from '@/lib/rrhh/comentarios-server'
import { getPoliticaAnticipacion } from '@/lib/rrhh/politicas'
import { ETIQUETA_UNIDAD, primeraFechaValida } from '@/lib/rrhh/anticipacion'
import { accionesDeSolicitudes } from '@/lib/rrhh/permisos-guiado/acciones-server'
import { getConfirmacionesPendientes } from '@/lib/rrhh/permisos-guiado/pendientes'
import { esPorResolver } from '@/lib/rrhh/permisos-guiado/presentacion'
import { SolicitudesView } from '@/components/rrhh/solicitudes-view'
import { PorConfirmar } from '@/components/rrhh/permisos/por-confirmar'

export default async function VacacionesPage({ searchParams }: {
  searchParams: Promise<{ grupo?: string }>
}) {
  const { grupo } = await searchParams
  const grupoInicial = grupo === 'rrhh' || grupo === 'jefatura' || grupo === 'listas' || grupo === 'todas' ? grupo : undefined
  const ctx = await requireRrhhPerms()
  const { email, perms, alcance, ambito } = ctx
  const hoy = fechaEnHonduras()
  const anioActual = Number(hoy.slice(0, 4))

  const [solicitudes, colaboradores, feriados, politica] = await Promise.all([
    getSolicitudes(ambito, alcance),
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
  const comentariosPorId = await getComentariosDeSolicitudes(ambito, solicitudes.map(s => s.id))
  const comentarios = Object.fromEntries(comentariosPorId)

  // Los botones de las guiadas (flujo 2), decididos acá con las reglas de las etapas; y lo que espera
  // a RRHH, que LANZA si no se pudo leer entero: se avisa y la bandeja sigue.
  const [guiadas, confirmaciones, miId] = await Promise.all([
    accionesDeSolicitudes(ctx, solicitudes, hoy),
    getConfirmacionesPendientes().then(
      items => ({ ok: true as const, items }),
      () => ({ ok: false as const }),
    ),
    // Lo propio no se captura por el formulario de una etapa (ver capturaPorUnaEtapa).
    miColaboradorId(email),
  ])

  const pendientes = solicitudes.filter(s => s.estado === 'pendiente')
  const solapamientos: Record<string, ResumenSolapamiento> = {}
  if (pendientes.length > 0) {
    const desde = pendientes.reduce((m, s) => (s.desde < m ? s.desde : m), pendientes[0]!.desde)
    const hasta = pendientes.reduce((m, s) => (s.hasta > m ? s.hasta : m), pendientes[0]!.hasta)
    const ausencias = await getAusenciasDelRango(ambito, alcance, desde, hasta)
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
  // No lanza: si no se pudo calcular, la bandeja sigue y la línea del saldo dice que no se pudo.
  const saldoDePropio = unico ? await getSaldoParaPantalla(ambito, alcance, unico.id, hoy) : null
  const saldoPropio = saldoDePropio?.saldo.disponible ?? null
  const saldoPropioFallo = unico !== undefined && saldoDePropio === null

  return (
    <div className="p-6 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="text-title text-brand-100">Vacaciones y permisos</h1>
        <p className="text-sm text-ink-60 mt-1">
          {solicitudes.filter(s => esPorResolver(s, guiadas.porId[s.id])).length} pendientes de{' '}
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
      <PorConfirmar resultado={confirmaciones} />
      {guiadas.incompleto && (
        <p role="alert" className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 text-sm text-ink-60">
          No se pudo comprobar la cadena de mando de algunas solicitudes: sus botones de aprobar no se
          muestran. Recarga en un momento.
        </p>
      )}
      <SolicitudesView
        solicitudes={solicitudes}
        colaboradores={colaboradores}
        aniosFaltantes={aniosFaltantes}
        solapamientos={solapamientos}
        saldoPropio={saldoPropio}
        saldoPropioFallo={saldoPropioFallo}
        miEmail={email}
        hoy={hoy}
        anticipacion={anticipacion}
        puedeAprobar={perms.canApprove}
        puedeCrear={perms.canCreate}
        puedeEditar={perms.canEdit}
        comentarios={comentarios}
        acciones={guiadas.porId}
        miColaboradorId={miId}
        grupoInicial={grupoInicial}
      />
    </div>
  )
}
