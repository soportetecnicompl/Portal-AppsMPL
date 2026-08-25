'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA } from './alcance'
import { requireRrhhPerms } from './guard'
import { diasDeIncapacidad, type TipoIncapacidad } from './incapacidades'
import { getIncapacidad } from './incapacidades-server'
import { getFeriados } from './solicitudes'

const RUTA = '/portales/rrhh'

function revalidar() {
  revalidatePath(RUTA, 'layout')
}

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Escrituras de las incapacidades.
 *
 * Cada acción llama al guard ANTES de tocar la base: una server action es un endpoint HTTP real y
 * el layout no la protege.
 *
 * ── El caso primero, los días después ──
 * Es al revés de lo que decía el plan, y por una razón que apareció al construir la migración: los
 * días llevan `incapacidad_id` con clave foránea, así que **no pueden existir antes que el caso**.
 * La base lo impide, y está bien que lo impida: un día de incapacidad que no cuelga de ningún caso
 * es un día que nadie puede explicar.
 *
 * Si se corta entre los dos pasos queda un caso con menos días de los que le corresponden. Eso NO
 * es invisible: `getIncapacidades` compara los días registrados contra los que el rango dice que
 * deberían ser y marca el caso como incompleto, y `repararDias` lo completa. Es el mismo patrón que
 * `asegurarChecklist` en los procesos, y el mismo motivo: lo que puede quedar a medias tiene que
 * poder verse y arreglarse, no depender de que la escritura nunca falle.
 *
 * ── Los feriados NO bloquean registrar una incapacidad ──
 * Y sí bloquean crear vacaciones. La diferencia no es un descuido: unas vacaciones **consumen un
 * saldo**, así que un conteo inflado por feriados sin cargar le roba días a una persona y hay que
 * detenerlo. Una incapacidad no consume nada — es un hecho médico que ya ocurrió, y negarse a
 * registrarlo porque falta cargar la Semana Morazánica sería peor que registrarlo con un aviso.
 * El aviso viaja en el conteo, y el reparto sí se niega cuando de verdad depende de eso.
 *
 * ── Y NO se escribe en `activity_log` ──
 * Los procesos de onboarding y offboarding sí lo hacen, porque IT trabaja en ellos. Una incapacidad
 * no: `activity_log` es el feed que se muestra en IT Manager
 * (components/it-manager/activity-feed.tsx), y una línea que diga "incapacidad por enfermedad del 3
 * al 12" pondría un dato de salud delante de una audiencia que no tiene por qué verlo. El registro
 * del caso ya queda en `rrhh_incapacidades` con `registrado_por_email`, `created_at` y, al anular,
 * quién lo anuló y por qué. La trazabilidad no se pierde: cambia de tabla, a una que el alcance de
 * RRHH protege.
 */

const TIPOS: readonly TipoIncapacidad[] = ['enfermedad', 'maternidad', 'riesgo_profesional']

/**
 * Materializa los días hábiles del caso en `rrhh_ausencias`. Idempotente.
 *
 * El `upsert` ACTUALIZA en conflicto en vez de ignorar, a diferencia de `registrarAusenciaDirecta`.
 * Es deliberado: si la persona ya tenía ese día registrado como incapacidad suelta —sin caso, como
 * los que dejó `registrarAusenciaDirecta` antes de que existiera esta tabla— ignorarlo dejaría el
 * caso con menos días para siempre, marcado como incompleto sin forma de arreglarlo. Actualizar lo
 * ADOPTA: es el mismo hecho, ahora con su caso colgado.
 *
 * Pisar un día de OTRO caso no es posible porque `registrarIncapacidad` no deja solaparse, y los
 * días de un caso anulado ya fueron borrados.
 */
async function asegurarDias(
  incapacidadId: string,
  employeeId: string,
  desde: string,
  hasta: string,
  email: string,
): Promise<Resultado<{ dias: number }>> {
  const { fechas: feriados, aniosConMoviles } = await getFeriados()
  const conteo = diasDeIncapacidad(desde, hasta, feriados, aniosConMoviles)

  if (conteo.fechasHabiles.length === 0) {
    return { ok: true, dias: 0 }
  }

  const { error } = await getSupabase()
    .from('rrhh_ausencias')
    .upsert(
      conteo.fechasHabiles.map(fecha => ({
        employee_id: employeeId,
        fecha,
        tipo: 'incapacidad',
        origen: 'directa',
        incapacidad_id: incapacidadId,
        registrado_por_email: email,
      })),
      { onConflict: 'employee_id,fecha,tipo' },
    )

  if (error) {
    return { ok: false, error: `No se pudieron registrar los días de la incapacidad: ${error.message}` }
  }
  return { ok: true, dias: conteo.fechasHabiles.length }
}

/**
 * Registra una incapacidad y materializa sus días.
 *
 * ── Por qué no puede solaparse con otra ──
 * No es una regla de negocio inventada: `rrhh_ausencias` tiene `unique (employee_id, fecha, tipo)`,
 * así que dos casos que compartan un día se pelearían por la misma fila. El segundo quedaría con
 * menos días de los que le corresponden y marcado como incompleto **para siempre**, porque repararlo
 * significaría robarle el día al primero. Vale más rechazarlo con el caso que estorba a la vista.
 */
export async function registrarIncapacidad(datos: {
  employeeId: string
  tipo: TipoIncapacidad
  desde: string
  hasta: string
  diasBoleta: number | null
  diagnostico?: string
  medico?: string
  centroMedico?: string
  boletaDocumentoId?: string | null
  notas?: string
}): Promise<Resultado<{ id: string; dias: number; diasCompletos: boolean }>> {
  const { email, perms, alcance } = await requireRrhhPerms()

  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para registrar incapacidades' }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  if (!TIPOS.includes(datos.tipo)) return { ok: false, error: 'Tipo de incapacidad no válido' }
  if (!datos.desde || !datos.hasta) return { ok: false, error: 'Faltan las fechas de la incapacidad' }
  if (datos.hasta < datos.desde) {
    return { ok: false, error: 'La fecha de fin es anterior a la de inicio' }
  }
  if (datos.diasBoleta !== null && (!Number.isInteger(datos.diasBoleta) || datos.diasBoleta <= 0)) {
    return { ok: false, error: 'Los días de la boleta tienen que ser un número entero mayor que cero' }
  }

  const sb = getSupabase()

  // Dos rangos se solapan si cada uno empieza antes de que el otro termine.
  const { data: choques, error: errorChoques } = await sb
    .from('rrhh_incapacidades')
    .select('id,desde,hasta')
    .eq('employee_id', datos.employeeId)
    .eq('estado', 'registrada')
    .lte('desde', datos.hasta)
    .gte('hasta', datos.desde)
    .limit(1)

  if (errorChoques) {
    return { ok: false, error: `No se pudo comprobar si hay otra incapacidad: ${errorChoques.message}` }
  }
  const choque = ((choques ?? []) as unknown as { desde: string; hasta: string }[])[0]
  if (choque) {
    return {
      ok: false,
      error: `Esta persona ya tiene una incapacidad registrada del ${choque.desde} al ` +
        `${choque.hasta}, y las dos comparten días. Anulá esa o ajustá las fechas.`,
    }
  }

  const { data, error } = await sb
    .from('rrhh_incapacidades')
    .insert({
      employee_id: datos.employeeId,
      tipo: datos.tipo,
      desde: datos.desde,
      hasta: datos.hasta,
      dias_boleta: datos.diasBoleta,
      diagnostico: datos.diagnostico?.trim() ?? '',
      medico: datos.medico?.trim() ?? '',
      centro_medico: datos.centroMedico?.trim() ?? '',
      // Cadena vacía a null: un uuid vacío rompe la clave foránea con un mensaje que no ayuda.
      boleta_documento_id: datos.boletaDocumentoId?.trim() || null,
      estado: 'registrada',
      registrado_por_email: email,
      notas: datos.notas?.trim() ?? '',
    })
    .select('id')
    .maybeSingle()

  if (error || !data) {
    return { ok: false, error: `No se pudo registrar la incapacidad: ${error?.message ?? 'sin datos'}` }
  }
  const id = (data as { id: string }).id

  const dias = await asegurarDias(id, datos.employeeId, datos.desde, datos.hasta, email)
  if (!dias.ok) {
    // El caso YA está guardado. Decirlo es lo que evita que alguien lo registre otra vez y choque
    // con el solapamiento sin entender por qué.
    return {
      ok: false,
      error: `${dias.error}. La incapacidad quedó registrada, pero sin sus días: abrila y usá ` +
        `"completar días".`,
    }
  }

  revalidar()
  return { ok: true, id, dias: dias.dias, diasCompletos: dias.dias > 0 }
}

/**
 * Completa los días de un caso al que le faltan. Idempotente, y seguro de repetir.
 *
 * Existe porque la escritura de los días puede fallar después de que el caso quedó guardado. Sin
 * esto, la única salida sería anular y volver a registrar — que pierde el rastro de algo que sí pasó.
 */
export async function repararDias(id: string): Promise<Resultado<{ dias: number }>> {
  const { email, perms, alcance } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para editar incapacidades' }

  const caso = await getIncapacidad(id)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (caso.estado === 'anulada') {
    return { ok: false, error: 'Esa incapacidad está anulada: sus días se revirtieron a propósito' }
  }

  const r = await asegurarDias(id, caso.employee_id, caso.desde, caso.hasta, email)
  if (!r.ok) return r

  revalidar()
  return { ok: true, dias: r.dias }
}

/**
 * Anula una incapacidad y revierte sus días.
 *
 * No se borra: una incapacidad registrada por error igual pasó por las manos de alguien, y borrar la
 * fila destruiría el rastro de que existió.
 *
 * ── El orden lo elige cómo falla ──
 * Primero los días, después el estado. Si se corta en medio queda un caso REGISTRADA sin sus días —
 * que la lista marca como incompleto, y reintentar la anulación lo termina. Al revés quedaría un caso
 * ANULADA cuyos días la planilla sigue contando como ausencia: un error que no se ve y que cuesta
 * dinero. Entre dos formas de fallar, se elige la que se nota.
 */
export async function anularIncapacidad(
  id: string,
  motivo: string,
): Promise<Resultado<{ diasRevertidos: number }>> {
  const { email, perms, alcance } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para anular incapacidades' }

  // El CHECK de la base también lo exige. Acá se comprueba para dar un mensaje en vez de un error
  // de constraint, que es lo que vería la persona si sólo confiáramos en la base.
  if (!motivo.trim()) {
    return { ok: false, error: 'Escribí por qué se anula: queda en el registro' }
  }

  const caso = await getIncapacidad(id)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (caso.estado === 'anulada') return { ok: true, diasRevertidos: 0 }

  const sb = getSupabase()

  const { error: errorDias } = await sb
    .from('rrhh_ausencias')
    .delete()
    .eq('incapacidad_id', id)

  if (errorDias) {
    return { ok: false, error: `No se pudieron revertir los días: ${errorDias.message}` }
  }

  const { error } = await sb
    .from('rrhh_incapacidades')
    .update({
      estado: 'anulada',
      anulado_por_email: email,
      anulado_en: new Date().toISOString(),
      motivo_anulacion: motivo.trim(),
    })
    .eq('id', id)

  if (error) {
    return {
      ok: false,
      error: `Los días se revirtieron pero la incapacidad no quedó anulada: ${error.message}. ` +
        `Volvé a intentarlo.`,
    }
  }

  revalidar()
  return { ok: true, diasRevertidos: caso.diasRegistrados }
}
