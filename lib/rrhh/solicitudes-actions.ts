'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA } from './alcance'
import { requireRrhhPerms } from './guard'
import { aniosSinFeriados, contarDiasHabiles, expandirDias } from './habiles'
import { puedeAccionar, type EstadoSolicitud } from './estados-solicitud'
import { calcularSaldo, periodosDe } from './saldo'
import { getAusencias, getFeriados, getSolicitud } from './solicitudes'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/** Los tipos que consumen saldo de vacaciones. Los permisos no lo consumen. */
const CONSUME_SALDO = new Set(['vacaciones'])

/**
 * Solicitudes de vacaciones y permisos.
 *
 * Cada acción llama al guard antes de tocar la base: una server action es un endpoint HTTP y el
 * layout no la protege.
 */

/**
 * Calcula los días hábiles de un rango y avisa si falta cargar feriados.
 *
 * El aviso no es cosmético. Si un año no tiene feriados cargados, el conteo da MÁS días hábiles de
 * los reales y el número sale plausible: nadie lo notaría. Preferimos rechazar la operación antes
 * que registrar un cálculo que sabemos incompleto.
 */
async function diasDelRango(
  desde: string,
  hasta: string,
): Promise<{ ok: true; dias: number; fechas: string[] } | { ok: false; error: string }> {
  const { fechas: feriados, anios } = await getFeriados()

  const faltantes = aniosSinFeriados(desde, hasta, anios)
  if (faltantes.length > 0) {
    return {
      ok: false,
      error: `No hay feriados cargados para ${faltantes.join(' y ')}. Sin ellos el conteo de días ` +
        `hábiles daría más días de los reales. Cargalos en el catálogo de feriados antes de ` +
        `continuar.`,
    }
  }

  const dias = contarDiasHabiles(desde, hasta, feriados)
  if (dias === 0) {
    return { ok: false, error: 'El rango elegido no tiene ningún día hábil.' }
  }
  return { ok: true, dias, fechas: expandirDias(desde, hasta, feriados) }
}

/**
 * El saldo disponible de vacaciones de una persona, derivado.
 *
 * Se recalcula cada vez que se necesita, desde los períodos y las ausencias. No hay contador que
 * consultar ni que mantener.
 */
async function saldoDisponible(employeeId: string, hoy: string): Promise<number> {
  const sb = getSupabase()

  const [{ data: emp }, { data: periodosBase }] = await Promise.all([
    sb.from('employees').select('start_date').eq('id', employeeId).maybeSingle(),
    sb.from('rrhh_periodos_vacaciones').select('numero,desde,hasta,dias_derecho,dias_iniciales')
      .eq('employee_id', employeeId),
  ])

  const inicio = (emp as { start_date: string | null } | null)?.start_date ?? null

  // Los períodos de la base (que traen la carga inicial) tienen prioridad sobre los calculados:
  // si RRHH ya conció los saldos, esa es la verdad. Si no hay filas, se derivan de la antigüedad.
  const guardados = (periodosBase ?? []) as unknown as {
    numero: number; desde: string; hasta: string; dias_derecho: number; dias_iniciales: number
  }[]
  const periodos = guardados.length > 0
    ? guardados.map(p => ({
        numero: p.numero, desde: p.desde, hasta: p.hasta,
        dias_derecho: Number(p.dias_derecho), dias_iniciales: Number(p.dias_iniciales),
      }))
    : periodosDe(inicio, hoy)

  const { data: ausencias } = await sb
    .from('rrhh_ausencias')
    .select('periodo_id')
    .eq('employee_id', employeeId)
    .eq('tipo', 'vacaciones')

  const tomados = ((ausencias ?? []) as unknown as { periodo_id: string | null }[])
    .map(() => ({ periodo: null, dias: 1 }))

  return calcularSaldo({ periodos, tomados, hoy }).disponible
}

export async function crearSolicitud(datos: {
  employeeId: string
  tipo: 'vacaciones' | 'permiso_con_sueldo' | 'permiso_sin_sueldo' | 'home_office'
  desde: string
  hasta: string
  motivo: string
}): Promise<Resultado<{ id: string }>> {
  const { email, perms, alcance } = await requireRrhhPerms()

  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para crear solicitudes' }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (datos.hasta < datos.desde) {
    return { ok: false, error: 'La fecha de fin no puede ser anterior a la de inicio' }
  }

  const rango = await diasDelRango(datos.desde, datos.hasta)
  if (!rango.ok) return rango

  if (CONSUME_SALDO.has(datos.tipo)) {
    const hoy = new Date().toISOString().slice(0, 10)
    const disponible = await saldoDisponible(datos.employeeId, hoy)
    if (rango.dias > disponible) {
      return {
        ok: false,
        error: `La solicitud son ${rango.dias} días hábiles y el saldo disponible es ${disponible}.`,
      }
    }
  }

  const { data, error } = await getSupabase()
    .from('rrhh_solicitudes')
    .insert({
      employee_id: datos.employeeId,
      tipo: datos.tipo,
      estado: 'pendiente',
      desde: datos.desde,
      hasta: datos.hasta,
      dias_habiles: rango.dias,
      motivo: datos.motivo.trim(),
      solicitante_email: email,
    })
    .select('id')
    .maybeSingle()

  if (error || !data) {
    return { ok: false, error: `No se pudo crear la solicitud: ${error?.message ?? 'sin datos'}` }
  }
  revalidar()
  return { ok: true, id: (data as { id: string }).id }
}

/**
 * Aprueba una solicitud y MATERIALIZA sus ausencias.
 *
 * ── Por qué las dos cosas en una acción ──
 * Si fueran dos, existiría una solicitud aprobada que la planilla no ve. La materialización no es
 * un paso posterior: es lo que significa aprobar.
 *
 * ── El orden, y por qué este y no el otro ──
 * Primero las ausencias, después el estado. Son dos escrituras y supabase-js no hace
 * transacciones, así que hay que elegir cómo falla:
 *
 *   estado → ausencias: si falla en medio queda una solicitud APROBADA SIN ausencias. La planilla
 *     no ve la falta y el saldo no la descuenta. Es la respuesta equivocada, en silencio.
 *   ausencias → estado: si falla en medio quedan ausencias con la solicitud aún pendiente. El
 *     saldo ya las cuenta —son hechos reales— y reintentar la aprobación la completa, porque el
 *     unique (empleado, fecha, tipo) hace el insert idempotente.
 *
 * Se elige el segundo: se auto-cura al reintentar en vez de mentir.
 *
 * ── Se revalida el saldo acá, no solo al solicitar ──
 * Entre solicitar y aprobar puede haber pasado otra solicitud de la misma persona. La aprobación
 * es el momento en que el saldo se compromete, así que es donde hay que mirarlo.
 */
export async function resolverSolicitud(
  solicitudId: string,
  siguiente: EstadoSolicitud,
  resolucion = '',
): Promise<Resultado> {
  const { email, perms, alcance } = await requireRrhhPerms()

  const solicitud = await getSolicitud(alcance, solicitudId)
  if (!solicitud) return { ok: false, error: 'La solicitud no existe o está fuera de tu alcance' }

  const decision = puedeAccionar(solicitud, siguiente, {
    email,
    canApprove: perms.canApprove,
    canEdit: perms.canEdit,
  })
  if (!decision.ok) return { ok: false, error: decision.error }

  const sb = getSupabase()
  const hoy = new Date().toISOString().slice(0, 10)

  if (siguiente === 'aprobada') {
    const rango = await diasDelRango(solicitud.desde, solicitud.hasta)
    if (!rango.ok) return rango

    if (CONSUME_SALDO.has(solicitud.tipo)) {
      const disponible = await saldoDisponible(solicitud.employee_id, hoy)
      if (rango.dias > disponible) {
        return {
          ok: false,
          error: `No se puede aprobar: son ${rango.dias} días hábiles y el saldo disponible ahora ` +
            `es ${disponible}. Pudo haberse aprobado otra solicitud en el medio.`,
        }
      }
    }

    // 1. Las ausencias primero. `upsert` con ignoreDuplicates para que un reintento no falle:
    // el unique de la tabla es lo que hace idempotente esta operación.
    const { error: errorAusencias } = await sb
      .from('rrhh_ausencias')
      .upsert(
        rango.fechas.map(fecha => ({
          employee_id: solicitud.employee_id,
          fecha,
          tipo: solicitud.tipo,
          origen: 'solicitud',
          solicitud_id: solicitud.id,
          // periodo_id queda nulo: el motor de saldo lo atribuye FIFO al leer. Misma decisión
          // que el saldo derivado — no guardar una atribución que pueda quedar desincronizada.
          periodo_id: null,
          registrado_por_email: email,
        })),
        { onConflict: 'employee_id,fecha,tipo', ignoreDuplicates: true },
      )
    if (errorAusencias) {
      return { ok: false, error: `No se pudieron registrar las ausencias: ${errorAusencias.message}` }
    }
  }

  if (siguiente === 'cancelada' && solicitud.estado === 'aprobada') {
    // Cancelar una aprobada obliga a revertir sus ausencias: si quedaran, el saldo seguiría
    // descontando días que la persona no tomó.
    const { error } = await sb.from('rrhh_ausencias').delete().eq('solicitud_id', solicitud.id)
    if (error) {
      return { ok: false, error: `No se pudieron revertir las ausencias: ${error.message}` }
    }
  }

  // 2. El estado, al final.
  const { error } = await sb
    .from('rrhh_solicitudes')
    .update({
      estado: siguiente,
      aprobador_email: siguiente === 'pendiente' ? '' : email,
      resolucion: resolucion.trim(),
      resuelto_el: siguiente === 'pendiente' ? null : new Date().toISOString(),
    })
    .eq('id', solicitud.id)

  if (error) {
    return {
      ok: false,
      error: `Las ausencias se registraron pero no se pudo cambiar el estado de la solicitud ` +
        `(${error.message}). Volvé a intentar la aprobación: no se van a duplicar.`,
    }
  }

  revalidar()
  return { ok: true }
}

/**
 * Registra una ausencia directamente, sin solicitud.
 *
 * Es el camino de RRHH para una incapacidad o una falta injustificada: hechos que no se piden ni
 * se aprueban, simplemente ocurrieron. La planilla las trata igual que las que vienen de una
 * solicitud, y por eso viven en la misma tabla.
 */
export async function registrarAusenciaDirecta(datos: {
  employeeId: string
  desde: string
  hasta: string
  tipo: 'incapacidad' | 'falta_injustificada' | 'permiso_sin_sueldo'
  notas?: string
}): Promise<Resultado<{ dias: number }>> {
  const { email, perms, alcance } = await requireRrhhPerms()

  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para registrar ausencias' }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  const rango = await diasDelRango(datos.desde, datos.hasta)
  if (!rango.ok) return rango

  const { error } = await getSupabase()
    .from('rrhh_ausencias')
    .upsert(
      rango.fechas.map(fecha => ({
        employee_id: datos.employeeId,
        fecha,
        tipo: datos.tipo,
        origen: 'directa',
        registrado_por_email: email,
        notas: datos.notas?.trim() ?? '',
      })),
      { onConflict: 'employee_id,fecha,tipo', ignoreDuplicates: true },
    )
  if (error) return { ok: false, error: `No se pudieron registrar las ausencias: ${error.message}` }

  revalidar()
  return { ok: true, dias: rango.dias }
}

// ── Carga inicial de saldos ─────────────────────────────────────────────────────

/**
 * Escribe los períodos de vacaciones de un colaborador con el ajuste de la carga inicial.
 *
 * ── Qué queda escrito, y por qué así ──
 * Los períodos se escriben CALCULADOS —`dias_derecho` según el artículo 346— y el ajuste que hace
 * falta para que el sistema coincida con el Excel va en `dias_iniciales` del período más reciente.
 *
 * Así, siempre se puede responder la pregunta que importa: "¿este número lo calculó el sistema o
 * vino del Excel?". Si el ajuste estuviera mezclado en `dias_derecho`, un error de importación
 * quedaría indistinguible de un error de cálculo — que es exactamente lo que la conciliación
 * existe para evitar.
 *
 * ── El ajuste puede ser NEGATIVO, y está bien ──
 * El caso más común es que el Excel diga MENOS días que el artículo: casi siempre porque se
 * tomaron días antes de que existiera el sistema y no hay ausencias que los registren. Un ajuste
 * negativo es la forma honesta de decir "esta es la historia que el sistema no vio", en vez de
 * inventar ausencias con fechas que nadie recuerda.
 *
 * Es idempotente: se puede volver a correr para corregir una carga mal hecha.
 */
export async function cargarSaldoInicial(
  employeeId: string,
  ajuste: number,
): Promise<Resultado<{ periodos: number }>> {
  const { perms, alcance } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para cargar saldos' }
  if (!alcanzaA(alcance, employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  const sb = getSupabase()
  const hoy = new Date().toISOString().slice(0, 10)

  const { data: emp, error: errorEmp } = await sb
    .from('employees').select('start_date').eq('id', employeeId).maybeSingle()
  if (errorEmp) return { ok: false, error: errorEmp.message }

  const inicio = (emp as { start_date: string | null } | null)?.start_date ?? null
  if (!inicio) {
    return {
      ok: false,
      error: 'Ese colaborador no tiene fecha de ingreso. Cargala primero: sin ella no se puede ' +
        'calcular a qué períodos tiene derecho, y cargar un saldo sobre eso sería apoyarlo en una ' +
        'suposición.',
    }
  }

  const periodos = periodosDe(inicio, hoy)
  if (periodos.length === 0) {
    return { ok: false, error: 'Ese colaborador todavía no cumple un año: no tiene períodos que cargar.' }
  }

  const { error } = await sb.from('rrhh_periodos_vacaciones').upsert(
    periodos.map((p, i) => ({
      employee_id: employeeId,
      numero: p.numero,
      desde: p.desde,
      hasta: p.hasta,
      dias_derecho: p.dias_derecho,
      // El ajuste va entero en el ÚLTIMO período: es el más reciente y el que sigue vivo, así que
      // es donde el saldo lo va a poder usar. Repartirlo entre todos escondería su origen.
      dias_iniciales: i === periodos.length - 1 ? ajuste : 0,
    })),
    { onConflict: 'employee_id,numero' },
  )
  if (error) return { ok: false, error: `No se pudieron cargar los períodos: ${error.message}` }

  revalidar()
  return { ok: true, periodos: periodos.length }
}
