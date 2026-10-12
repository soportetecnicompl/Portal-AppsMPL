import { fechaEnHonduras } from '@/lib/fechas'
import { fechaCorta } from '@/lib/formato'
import { UserX } from 'lucide-react'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaborador } from '@/lib/rrhh/queries'
import { getSaldo } from '@/lib/rrhh/saldo-server'
import { getContratosPendientesDeFirma } from '@/lib/rrhh/contratos-documento-server'
import { getMisAutoevaluaciones } from '@/lib/rrhh/autoevaluacion-server'
import { getRondasPendientes } from '@/lib/rrhh/pulse/pulse-server'
import { proximoVencimiento } from '@/lib/rrhh/saldo'
import {
  getAusenciasDelDepartamento, getAusenciasDelRango, getFeriados, getSolicitudes,
} from '@/lib/rrhh/solicitudes'
import { getIncapacidadesDe } from '@/lib/rrhh/incapacidades-server'
import { construirMes, mesDe, rangoVisible } from '@/lib/rrhh/calendario'
import { antiguedad, diasVacacionesPorAntiguedad, textoAntiguedad } from '@/lib/rrhh/organigrama'
import { ausentesHoy, pendientesDe, proximasSalidas, sumarDias } from '@/lib/rrhh/tablero'
import { TableroView } from '@/components/rrhh/tablero-view'
import { Migaja } from '@/components/migaja'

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
 * que ya muestra "Mis vacaciones".
 *
 * ── Ventana de "próximas salidas" ──
 * Dos semanas. No es un número redondo por gusto: es el horizonte en el que todavía se puede
 * mover una fecha propia si medio equipo va a estar fuera. Más lejos, la lista se llena de cosas
 * sobre las que no se va a decidir nada hoy.
 */
const VENTANA_DIAS = 14

export default async function InicioPage() {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const hoy = fechaEnHonduras()

  const employeeId = await miColaboradorId(email)

  // Sin fila en el padrón no hay tablero propio, y eso NO es un error: un contador externo o una
  // cuenta de servicio administra RRHH sin ser empleado. Se dice, en vez de mostrar una pantalla
  // en cero que se leería como "no te corresponde nada".
  if (employeeId === null) {
    return (
      <div className="p-6 space-y-5">
        <Migaja />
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

  const [yo, saldo, solicitudes, incapacidades, ausencias, feriados, contratosPorFirmar, autoevaluaciones, pulse] = await Promise.all([
    getColaborador(ambito, alcance, employeeId),
    getSaldo(ambito, alcance, employeeId, hoy),
    getSolicitudes(alcance, { employeeId }),
    getIncapacidadesDe(alcance, employeeId),
    // Mismo criterio que el calendario: con alcance 'propio' se ve el departamento con los motivos
    // sensibles velados; con cualquier otro, lo que el alcance ya permite.
    alcance.tipo === 'propio'
      ? getAusenciasDelDepartamento(ambito, employeeId, visible.desde, hasta)
      : getAusenciasDelRango(alcance, visible.desde, hasta),
    getFeriados(),
    // Sólo el id y la fecha: el tablero necesita saber que hay algo pendiente, no leer el contrato.
    getContratosPendientesDeFirma(alcance, employeeId),
    getMisAutoevaluaciones(employeeId),
    // Las encuestas Pulse abiertas para su grupo que todavía no respondió. El tablero solo avisa:
    // las preguntas se ven en /pulse/responder.
    getRondasPendientes(ambito, employeeId, hoy).catch((e: unknown) => {
      // Es un aviso opcional: que falle (p. ej. la migración del Pulse sin correr) no tumba el Inicio.
      console.error('Pulse: no se pudieron leer las encuestas pendientes:', e instanceof Error ? e.message : 'error desconocido')
      return [] as Awaited<ReturnType<typeof getRondasPendientes>>
    }),
  ])

  const anios = antiguedad(yo?.start_date, hoy)
  const semanas = construirMes(mes, ausencias, { feriados: feriados.fechas, hoy })

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">
          Hola{yo ? `, ${yo.first_name}` : ''}
        </h1>
        <p className="text-sm text-ink-60 mt-1">
          {anios && `${textoAntiguedad(anios)} en la empresa · `}
          {anios && `${diasVacacionesPorAntiguedad(anios.anios + 1)} días al cumplir el próximo año`}
        </p>
      </header>

      <TableroView
        saldo={saldo?.saldo ?? null}
        vencimiento={saldo ? proximoVencimiento(saldo.saldo) : null}
        pendientes={pendientesDe({
          solicitudes,
          incapacidades,
          contratos: contratosPorFirmar,
          // Sólo las que todavía no envió: una ya enviada no espera nada de la persona.
          autoevaluaciones: autoevaluaciones.abiertas
            .filter(a => !a.enviada)
            .map(a => ({ evaluacionId: a.evaluacionId, periodo: a.periodo })),
          pulse: pulse.map(p => ({ rondaId: p.ronda.id, nombre: p.ronda.nombre, cierra: p.ronda.cierra ? fechaCorta(`${p.ronda.cierra}T12:00:00Z`) : null })),
        })}
        ausentes={ausentesHoy(ausencias, hoy, employeeId)}
        salidas={proximasSalidas(ausencias, feriados.fechas, hoy, {
          dias: VENTANA_DIAS, miEmployeeId: employeeId,
        })}
        ventanaDias={VENTANA_DIAS}
        semanas={semanas}
        mes={mes}
        hoy={hoy}
        puedeReportarIncapacidad={!perms.canEdit}
      />
    </div>
  )
}
