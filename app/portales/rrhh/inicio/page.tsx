import { fechaEnHonduras } from '@/lib/fechas'
import { UserX } from 'lucide-react'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaborador } from '@/lib/rrhh/queries'
import { getSaldoParaPantalla } from '@/lib/rrhh/saldo-pantalla'
import { getMisPendientes } from '@/lib/rrhh/pendientes-server'
import { proximoVencimiento } from '@/lib/rrhh/saldo'
import { getAusenciasDelDepartamento, getAusenciasDelRango, getFeriados, getSolicitudes } from '@/lib/rrhh/solicitudes'
import { construirMes, mesDe, rangoVisible } from '@/lib/rrhh/calendario'
import { antiguedad, diasVacacionesPorAntiguedad, textoAntiguedad } from '@/lib/rrhh/organigrama'
import { ausentesHoy, proximasSalidas, sumarDias } from '@/lib/rrhh/tablero'
import { TableroView } from '@/components/rrhh/tablero-view'
import { AccionesInicio } from '@/components/rrhh/acciones-inicio'
import { PorResolverEquipoView } from '@/components/rrhh/por-resolver-equipo'
import { contextoDeItems } from '@/lib/rrhh/por-resolver-contexto-server'
import { accionesDeSolicitudes } from '@/lib/rrhh/permisos-guiado/acciones-server'
import { porResolverDelEquipo } from '@/lib/rrhh/por-resolver-equipo'
import { SolicitudesRecientes } from '@/components/rrhh/solicitudes-recientes'
import { solicitudesRecientes } from '@/lib/rrhh/solicitudes-recientes'
import { puedePedirTramites } from '@/lib/rrhh/permissions'
import { fechaLarga, saludoSegunHora } from '@/lib/rrhh/saludo'

/**
 * El tablero: la primera pantalla de quien entra a RRHH sin administrarlo.
 *
 * ── Qué reemplaza ──
 * El colaborador aterrizaba en una lista y tenía que recorrer cuatro pantallas para saber lo que
 * necesita en dos segundos: cuántos días tengo, qué pedí y en qué va, quién está fuera hoy, quién
 * sale pronto. Acá está todo junto, y de ahí salen los botones a las pantallas que sí hacen algo.
 *
 * Absorbe además la entrada "Solicitudes" del menú, que era una pantalla entera para responder una
 * pregunta de una línea — y que se leía como una sección aparte cuando en realidad era lo mismo
 * que ya muestra "Vacaciones y Permisos".
 *
 * ── Ventana de "próximas salidas" ──
 * Dos semanas. No es un número redondo por gusto: es el horizonte en el que todavía se puede
 * mover una fecha propia si medio equipo va a estar fuera. Más lejos, la lista se llena de cosas
 * sobre las que no se va a decidir nada hoy.
 */
const VENTANA_DIAS = 14

export default async function InicioPage() {
  const ctx = await requireRrhhPerms()
  const { email, perms, alcance, ambito } = ctx
  const hoy = fechaEnHonduras()

  const employeeId = await miColaboradorId(email)

  // Sin fila en el padrón no hay tablero propio, y eso NO es un error: un contador externo o una
  // cuenta de servicio administra RRHH sin ser empleado. Se dice, en vez de mostrar una pantalla
  // en cero que se leería como "no te corresponde nada".
  if (employeeId === null) {
    return (
      <div className="p-6 space-y-5">
        <h1 className="text-title text-brand-100">Inicio</h1>
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <UserX className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">
            Tu usuario no está vinculado a un colaborador del padrón.
          </p>
          <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
            Entrás con la cuenta <strong>{email}</strong>, que no tiene fila propia en el padrón, así
            que no hay saldo ni solicitudes que mostrar acá. El resto del módulo funciona igual.
          </p>
        </div>
      </div>
    )
  }

  const mes = mesDe(hoy)
  const visible = rangoVisible(mes)
  // El rango de las listas va más allá del mes visible: una salida dentro de la ventana puede caer
  // en el mes siguiente, y acotarla al mes la escondería justo los últimos días de cada mes.
  const hasta = sumarDias(hoy, VENTANA_DIAS) > visible.hasta ? sumarDias(hoy, VENTANA_DIAS) : visible.hasta

  const [yo, saldo, pendientes, ausencias, feriados, misSolicitudes] = await Promise.all([
    getColaborador(ambito, alcance, employeeId),
    // No lanza: si el saldo no se pudo calcular, la tarjeta lo dice y el resto del tablero sigue.
    getSaldoParaPantalla(ambito, alcance, employeeId, hoy),
    getMisPendientes({ ambito, alcance }, employeeId, hoy),
    // Mismo criterio que el calendario: con alcance 'propio' se ve el departamento con los motivos
    // sensibles velados; con cualquier otro, lo que el alcance ya permite.
    alcance.tipo === 'propio'
      ? getAusenciasDelDepartamento(ambito, employeeId, visible.desde, hasta)
      : getAusenciasDelRango(ambito, alcance, visible.desde, hasta),
    getFeriados(),
    // Solo las MÍAS, aunque el alcance deje ver más: esta lista es "lo que yo pedí".
    getSolicitudes(ambito, alcance, { employeeId }),
  ])

  // La franja de la jefatura: solo quien aprueba y su alcance es un equipo. RRHH (alcance «todos») tiene
  // su propia bandeja; un colaborador no aprueba nada.
  const equipo = perms.canApprove && alcance.tipo === 'equipo'
    ? await getSolicitudes(ambito, alcance, { estado: 'pendiente' })
    : null
  const accionesEquipo = equipo ? await accionesDeSolicitudes(ctx, equipo, hoy) : null
  const porResolver = equipo && accionesEquipo
    ? porResolverDelEquipo(equipo, accionesEquipo.porId, hoy)
    : null

  const contextoEquipo = porResolver ? await contextoDeItems({ ambito, alcance }, porResolver.items, hoy) : {}

  const anios = antiguedad(yo?.start_date, hoy)
  const semanas = construirMes(mes, ausencias, { feriados: feriados.fechas, hoy })

  return (
    <div className="p-6 space-y-5">
      <header>
        <h1 className="text-title text-brand-100">
          {saludoSegunHora()}{yo ? `, ${yo.first_name}` : ''}
        </h1>
        <p className="text-sm text-ink-60 mt-1">
          <span className="capitalize">{fechaLarga()}</span>
          {anios && ' · '}
          {anios && `${textoAntiguedad(anios)} en la empresa · `}
          {anios && `${diasVacacionesPorAntiguedad(anios.anios + 1)} días al cumplir el próximo año`}
        </p>
      </header>

      {porResolver && accionesEquipo && (
        <PorResolverEquipoView datos={porResolver} acciones={accionesEquipo.porId} contexto={contextoEquipo} />
      )}

      <AccionesInicio
        puedeReportarIncapacidad={!perms.canEdit}
        puedeTramites={puedePedirTramites(perms.role)}
      />

      <TableroView
        saldo={saldo?.saldo ?? null}
        vencimiento={saldo ? proximoVencimiento(saldo.saldo) : null}
        pendientes={pendientes}
        ausentes={ausentesHoy(ausencias, hoy, employeeId)}
        salidas={proximasSalidas(ausencias, feriados.fechas, hoy, {
          dias: VENTANA_DIAS, miEmployeeId: employeeId,
        })}
        ventanaDias={VENTANA_DIAS}
        semanas={semanas}
        mes={mes}
        hoy={hoy}
      />

      <SolicitudesRecientes solicitudes={solicitudesRecientes(misSolicitudes)} />
    </div>
  )
}
