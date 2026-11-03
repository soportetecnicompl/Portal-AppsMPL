import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getColaborador } from '@/lib/rrhh/queries'
import { getSaldoParaPantalla } from '@/lib/rrhh/saldo-pantalla'
import { proximoVencimiento } from '@/lib/rrhh/saldo'
import { getAusencias, getFeriados, getSolicitudes } from '@/lib/rrhh/solicitudes'
import { agruparEnTramos } from '@/lib/rrhh/calendario'
import { antiguedad, diasVacacionesPorAntiguedad, textoAntiguedad } from '@/lib/rrhh/organigrama'
import { getComentariosDeSolicitudes } from '@/lib/rrhh/comentarios-server'
import { viaDeCancelar } from '@/lib/rrhh/permisos-guiado/acciones'
import { MisVacacionesView } from '@/components/rrhh/mis-vacaciones-view'
import { Migaja } from '@/components/migaja'
import { CalendarPlus, UserX } from 'lucide-react'

/**
 * Autoservicio: mi saldo y mi historial.
 *
 * Es la pantalla del rol `colaborador`, pero sirve a todos: una jefatura y quien administra RRHH
 * también tienen vacaciones. Todo lo que lee pasa por el alcance, así que nadie ve acá nada que no
 * pudiera ver en el resto del módulo — lo que cambia es que está armado alrededor de UNA persona:
 * la que consulta.
 *
 * Pedir no se hace acá sino en /mis-vacaciones/nueva (el flujo guiado); esta pantalla lleva a él y
 * permite cancelar lo propio cuando las reglas lo dejan.
 */
export default async function MisVacacionesPage() {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const hoy = fechaEnHonduras()

  const employeeId = await miColaboradorId(email)

  // Sin fila en el padrón no hay saldo propio que mostrar, y eso NO es un error: un contador
  // externo o una cuenta de servicio administra RRHH sin ser empleado. Se dice, en vez de mostrar
  // una pantalla en cero que se leería como "no te corresponden vacaciones".
  if (employeeId === null) {
    return (
      <div className="p-6 space-y-5">
        <Migaja />
        <h1 className="text-title text-brand-100">Vacaciones y Permisos</h1>
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <UserX className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">
            Tu usuario no está vinculado a un colaborador del padrón.
          </p>
          <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">
            Administrás Recursos Humanos con la cuenta <strong>{email}</strong>, que no tiene una
            fila propia en el padrón — así que no hay saldo de vacaciones que mostrar acá. El resto
            del módulo funciona igual.
          </p>
        </div>
      </div>
    )
  }

  const [yo, saldo, solicitudes, ausencias, feriados] = await Promise.all([
    getColaborador(ambito, alcance, employeeId),
    // No lanza: si el saldo no se pudo calcular, el bloque lo dice y el historial sigue.
    getSaldoParaPantalla(ambito, alcance, employeeId, hoy),
    getSolicitudes(ambito, alcance, { employeeId }),
    getAusencias(ambito, alcance, employeeId),
    getFeriados(),
  ])

  const comentarios = Object.fromEntries(
    await getComentariosDeSolicitudes(ambito, solicitudes.map(s => s.id)),
  )

  // Qué puede cancelar y por qué vía, decidido acá con las mismas reglas que las acciones.
  const actor = { email, role: perms.role, canApprove: perms.canApprove, canEdit: perms.canEdit }
  const cancelables: Record<string, 1 | 2> = {}
  for (const s of solicitudes) {
    const via = viaDeCancelar({ fila: s, actor, hoy })
    if (via) cancelables[s.id] = via
  }

  const anios = antiguedad(yo?.start_date, hoy)

  // Las ausencias que RRHH registró directamente —incapacidades, faltas— no tienen solicitud, así
  // que no aparecerían en el historial de solicitudes. Se muestran aparte y agrupadas en tramos:
  // una incapacidad de cinco días es una ausencia, no cinco renglones.
  const directas = agruparEnTramos(ausencias.filter(a => a.origen === 'directa'), feriados.fechas)

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="text-title text-brand-100">Vacaciones y Permisos</h1>
        <p className="text-sm text-ink-60 mt-1">
          {yo ? `${yo.first_name} ${yo.last_name}` : email}
          {anios && ` · ${textoAntiguedad(anios)} en la empresa`}
          {/*
            El derecho del PRÓXIMO período, no una tasa anual: el artículo 346 sube la escala con
            la antigüedad (10, 12, 15, 20), así que decir "días por año" sería falso para quien
            está a punto de cambiar de tramo.
          */}
          {anios && ` · ${diasVacacionesPorAntiguedad(anios.anios + 1)} días al cumplir el próximo año`}
        </p>
        </div>
        {/* Pedir es el flujo guiado de /mis-vacaciones/nueva (vacaciones, Home Office, diligencia, salida). */}
        <a href="/portales/rrhh/mis-vacaciones/nueva"
           className="inline-flex items-center gap-1.5 min-h-11 md:min-h-0 px-3.5 py-2 rounded-sm bg-brand-100 text-ink-0 text-sm font-medium hover:bg-brand-hover transition-colors shrink-0">
          <CalendarPlus className="w-4 h-4" strokeWidth={2} aria-hidden />
          Nueva solicitud
        </a>
      </header>
      <MisVacacionesView
        miEmail={email}
        comentarios={comentarios}
        saldo={saldo}
        vencimiento={saldo ? proximoVencimiento(saldo.saldo) : null}
        solicitudes={solicitudes}
        directas={directas}
        startDate={yo?.start_date ?? null}
        cancelables={cancelables}
      />
    </div>
  )
}
