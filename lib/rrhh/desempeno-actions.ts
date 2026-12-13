'use server'
import { revalidatePath } from 'next/cache'
import { alcanzaA, normalizarEmail } from './alcance'
import { empresaDelColaborador } from './empresa-del-colaborador'
import { requireRrhhPerms } from './guard'
import { guardarRespuestaDeEvaluacion } from './respuestas-evaluacion'
import { ambitoUna, motivoSinEmpresaActiva, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { empresaDelSolicitante } from '@/lib/empresas/guard'
import {
  ESCALA_MAX, ESCALA_MIN, bloqueoEvaluacionesAnteriores, puedeEnviar, puedeEvaluar, puedeFirmar, validarAmonestacion,
  type TipoAmonestacion,
} from './desempeno'
import { getAmonestacion, getEvaluacion } from './desempeno-server'
import { avisarEvaluacionEnviada } from './avisos-server'

const RUTA = '/portales/rrhh'

function revalidar() {
  revalidatePath(RUTA, 'layout')
}

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Escrituras de evaluaciones y disciplina.
 *
 * Cada acción llama al guard ANTES de tocar la base: una server action es un endpoint HTTP real y el
 * layout no la protege.
 *
 * ── Dos compuertas que ningún permiso salta ──
 * 1. **Nadie se evalúa a sí mismo.** Ni un administrador. `colaborador` tiene `canCreate` desde el
 *    Incremento 2 —para pedir sus vacaciones— con alcance propio, así que exigir sólo el permiso y el
 *    alcance dejaba que alguien se evaluara y firmara su propia evaluación.
 * 2. **Sólo el evaluado firma.** Es lo único que hace que la firma signifique algo: si el evaluador
 *    pudiera firmar por él, "firmada" sería un campo que el evaluador se pone a sí mismo.
 *
 * Es la misma clase de regla que "nadie aprueba su propia solicitud" del Incremento 2.
 *
 * ── Quién evalúa y quién amonesta ──
 * Evaluar exige `canCreate` más el alcance: así una jefatura evalúa a su equipo sin tener `canEdit`,
 * que es lo que la mantiene fuera del expediente. Amonestar exige `canEdit`, o sea RRHH — aunque el
 * hecho lo reporte la jefatura. Si MPL quiere que la jefatura amoneste directamente, es un permiso
 * nuevo en la matriz y no un cambio acá.
 */

/** El correo de la persona en el padrón. Hace falta para las dos compuertas de arriba. */
async function correoDe(ambito: Ambito, employeeId: string): Promise<string | null> {
  const db = clienteConAmbito(ambito)
  const { data, error } = await db.tabla('employees', 'email').eq('id', employeeId).maybeSingle()

  if (error) throw new Error(`No se pudo leer el colaborador: ${error.message}`)
  if (!data) return null
  return (data as { email: string }).email ?? ''
}

// ── Evaluaciones ────────────────────────────────────────────────────────────────

export async function crearEvaluacion(datos: {
  employeeId: string
  periodo: string
}): Promise<Resultado<{ id: string; yaExistia: boolean }>> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const bloqueo = bloqueoEvaluacionesAnteriores()
  if (bloqueo) return bloqueo

  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para crear evaluaciones' }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  const periodo = datos.periodo.trim()
  if (!periodo) return { ok: false, error: 'Escribí el período que se evalúa, por ejemplo 2026-S1' }

  // En consolidado no se crea nada: la evaluación llevaría la empresa de quién sabe quién.
  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const db = clienteConAmbito(ambito)

  // Leída POR el ámbito: una persona de otra empresa devuelve `null` y no se le crea nada con la
  // empresa activa.
  const correo = await correoDe(ambito, datos.employeeId)
  if (correo === null) return { ok: false, error: 'Ese colaborador no existe' }

  const permiso = puedeEvaluar(email, correo)
  if (!permiso.ok) {
    return {
      ok: false,
      error: permiso.motivo === 'no_se_evalua_a_si_mismo'
        ? 'Nadie se evalúa a sí mismo. Esta evaluación la tiene que crear otra persona.'
        : 'Ese colaborador no tiene correo en el padrón, así que no se puede comprobar quién es. ' +
          'Cargalo antes de evaluarlo.',
    }
  }

  // El unique (employee_id, periodo) es la red; esto es la puerta, y devuelve la que ya existe en vez
  // de un error de constraint. Mismo patrón que `iniciarProceso` con el proceso abierto.
  const { data: previa, error: errorPrevia } = await db
    .tabla('rrhh_evaluaciones', 'id')
    .eq('employee_id', datos.employeeId)
    .eq('periodo', periodo)
    .maybeSingle()
  if (errorPrevia) {
    return { ok: false, error: `No se pudo comprobar si ya existe: ${errorPrevia.message}` }
  }
  if (previa) {
    revalidar()
    return { ok: true, id: (previa as { id: string }).id, yaExistia: true }
  }

  const { data, error } = await db.insertar('rrhh_evaluaciones', {
    employee_id: datos.employeeId,
    periodo,
    evaluador_email: email,
    estado: 'borrador',
  })

  const creada = data[0] as { id: string } | undefined
  if (error || !creada) {
    return { ok: false, error: `No se pudo crear la evaluación: ${error ?? 'sin datos'}` }
  }

  revalidar()
  return { ok: true, id: creada.id, yaExistia: false }
}

/**
 * Guarda la calificación de una competencia. Idempotente por `(evaluacion_id, competencia_nombre)`.
 *
 * El nombre y el peso se COPIAN del catálogo acá, no se leen al mostrar: una evaluación firmada tiene
 * que seguir diciendo lo mismo dentro de tres años, aunque el catálogo cambie.
 */
export async function guardarRespuesta(
  evaluacionId: string,
  datos: { competenciaId: string; calificacion: number; comentario?: string },
): Promise<Resultado> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  const bloqueo = bloqueoEvaluacionesAnteriores()
  if (bloqueo) return bloqueo
  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para evaluar' }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const evaluacion = await getEvaluacion(ambito, evaluacionId)
  if (!evaluacion) return { ok: false, error: 'Esa evaluación no existe' }
  if (!alcanzaA(alcance, evaluacion.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  // Una evaluación enviada o firmada NO se edita. Si se pudiera, el colaborador firmaría una cosa y
  // el expediente guardaría otra.
  if (evaluacion.estado !== 'borrador') {
    return { ok: false, error: 'Esta evaluación ya se envió y no se puede modificar' }
  }
  if (!Number.isInteger(datos.calificacion) ||
      datos.calificacion < ESCALA_MIN || datos.calificacion > ESCALA_MAX) {
    return { ok: false, error: `La calificación va de ${ESCALA_MIN} a ${ESCALA_MAX}` }
  }

  // El catálogo viene DENTRO de la evaluación, resuelto para el puesto de la persona. Reconstruirlo
  // acá con otra llamada era el camino a que la pantalla ofreciera una competencia que la acción no
  // reconoce — y esa es la clase de error que se ve como "esa competencia no existe".
  const competencia = evaluacion.catalogo.find(c => c.id === datos.competenciaId)
  if (!competencia) return { ok: false, error: 'Esa competencia no está en el catálogo activo' }

  // Con el origen desde que existe la autoevaluación: sin él, esta escritura y la del colaborador se
  // pisarían entre sí sobre la misma competencia. La respuesta lleva la empresa de la EVALUACIÓN.
  const error = await guardarRespuestaDeEvaluacion(clienteConAmbito(ambito), evaluacion.empresa_id, {
    evaluacionId,
    competenciaId: competencia.id,
    competenciaNombre: competencia.nombre,
    peso: competencia.peso,
    calificacion: datos.calificacion,
    comentario: datos.comentario?.trim() ?? '',
    origen: 'evaluador',
  })

  if (error) return { ok: false, error: `No se pudo guardar la calificación: ${error}` }

  revalidar()
  return { ok: true }
}

/**
 * Envía la evaluación al colaborador para que la firme.
 *
 * La comprobación de que está completa se RECALCULA desde la base, no se confía en lo que trajo la
 * pantalla: entre el render y el clic alguien pudo agregar una competencia al catálogo. Es la misma
 * disciplina que `cerrarProceso` con los bloqueos.
 */
export async function enviarEvaluacion(
  id: string,
  datos?: { planAccion?: string; comentario?: string },
): Promise<Resultado<{ avisoColaborador?: string }>> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  const bloqueo = bloqueoEvaluacionesAnteriores()
  if (bloqueo) return bloqueo
  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para evaluar' }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const evaluacion = await getEvaluacion(ambito, id)
  if (!evaluacion) return { ok: false, error: 'Esa evaluación no existe' }
  if (!alcanzaA(alcance, evaluacion.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (evaluacion.estado !== 'borrador') return { ok: true }

  // Recalculado desde la BASE: `getEvaluacion` releyó las respuestas y el catálogo del puesto hace
  // una línea. No se confía en lo que trajo la pantalla — entre el render y el clic alguien pudo
  // agregar una competencia al catálogo.
  const decision = puedeEnviar(evaluacion.respuestas, evaluacion.catalogo)
  if (!decision.ok) {
    return {
      ok: false,
      error: decision.motivo === 'sin_respuestas'
        ? 'La evaluación no tiene ninguna competencia calificada'
        : `Faltan competencias por calificar: ${decision.faltan.join(', ')}`,
    }
  }

  const error = await clienteConAmbito(ambito).escribir(
    'rrhh_evaluaciones',
    id,
    {
      estado: 'enviada',
      enviada_el: new Date().toISOString(),
      plan_accion: datos?.planAccion?.trim() ?? evaluacion.plan_accion,
      comentario_evaluador: datos?.comentario?.trim() ?? evaluacion.comentario_evaluador,
      updated_at: new Date().toISOString(),
    },
    'La evaluación',
  )

  if (error) return { ok: false, error: `No se pudo enviar la evaluación: ${error}` }

  // ── El aviso al colaborador ──
  //
  // Acordado en la reunión del 3 de septiembre. Va DESPUÉS del update y es best-effort: la
  // evaluación ya quedó enviada, que es lo que el evaluador pidió, y fallar la operación entera
  // porque Resend no contestó la dejaría en borrador por un correo.
  //
  // El correo NO lleva la calificación: dice que hay algo que revisar y a dónde ir. El detalle
  // vive detrás de la sesión de la persona. Es la misma línea que el módulo ya trazó con el
  // diagnóstico de una incapacidad.
  const aviso = await avisarEvaluacionEnviada({
    colaborador: evaluacion.colaborador,
    periodo: evaluacion.periodo,
    email: evaluacion.colaborador_email,
  })

  revalidar()
  return { ok: true, avisoColaborador: 'error' in aviso ? aviso.error : undefined }
}

/**
 * El colaborador firma su evaluación. Es la trazabilidad de que la vio.
 *
 * Sólo él puede: se compara el correo de la sesión con el del padrón. Un `canEdit` no alcanza, y no
 * alcanzar es el punto — una evaluación que el evaluador puede marcar como firmada no prueba nada.
 */
export async function firmarEvaluacion(
  id: string,
  comentario?: string,
): Promise<Resultado> {
  const { email } = await requireRrhhPerms()
  const bloqueo = bloqueoEvaluacionesAnteriores()
  if (bloqueo) return bloqueo

  // Autoservicio: quien firma es el evaluado, y el ámbito de su sesión es la empresa que tenga activa
  // en la franja, que puede no ser la de su evaluación (o ser el consolidado, que no encontraría
  // nada). Se lee con la empresa de la PERSONA por su correo —el mismo criterio que el alta pública
  // de tickets— y la titularidad se comprueba igual por correo más abajo.
  const empresaId = await empresaDelSolicitante(email)
  if (!empresaId) return { ok: false, error: 'No encontramos tu ficha en el padrón' }

  const evaluacion = await getEvaluacion(ambitoUna(empresaId), id)
  if (!evaluacion) return { ok: false, error: 'Esa evaluación no existe' }

  const esElEvaluado =
    !!evaluacion.colaborador_email &&
    normalizarEmail(evaluacion.colaborador_email) === normalizarEmail(email)

  const permiso = puedeFirmar(evaluacion.estado, esElEvaluado)
  if (!permiso.ok) {
    const mensajes = {
      no_es_el_evaluado: 'Sólo la persona evaluada puede firmar su evaluación',
      no_esta_enviada: 'Esta evaluación todavía no se envió',
      ya_firmada: 'Esta evaluación ya está firmada',
    }
    return { ok: false, error: mensajes[permiso.motivo] }
  }

  const error = await clienteConAmbito(ambitoUna(empresaId)).escribir(
    'rrhh_evaluaciones',
    id,
    {
      estado: 'firmada',
      firmada_el: new Date().toISOString(),
      comentario_colaborador: comentario?.trim() ?? '',
      updated_at: new Date().toISOString(),
    },
    'Tu evaluación',
  )

  if (error) return { ok: false, error: `No se pudo firmar: ${error}` }

  revalidar()
  return { ok: true }
}

/** Borra un BORRADOR. Una evaluación enviada o firmada no se borra: ya la vio alguien. */
export async function eliminarEvaluacion(id: string): Promise<Resultado> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  const bloqueo = bloqueoEvaluacionesAnteriores()
  if (bloqueo) return bloqueo
  if (!perms.canDelete) return { ok: false, error: 'No tenés permiso para borrar evaluaciones' }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const evaluacion = await getEvaluacion(ambito, id)
  if (!evaluacion) return { ok: false, error: 'Esa evaluación no existe' }
  if (!alcanzaA(alcance, evaluacion.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (evaluacion.estado !== 'borrador') {
    return { ok: false, error: 'Una evaluación que ya se envió no se borra: queda en el expediente' }
  }

  const error = await clienteConAmbito(ambito).borrar('rrhh_evaluaciones', id, 'La evaluación')
  if (error) return { ok: false, error: `No se pudo borrar: ${error}` }

  revalidar()
  return { ok: true }
}

// ── Amonestaciones ──────────────────────────────────────────────────────────────

/**
 * Registra una amonestación.
 *
 * La validación es espejo de los CHECK de la migración, y corre ANTES de tocar la base para que la
 * persona lea una frase en vez del nombre de un constraint. La base sigue siendo la que manda.
 */
export async function registrarAmonestacion(datos: {
  employeeId: string
  tipo: TipoAmonestacion
  fecha: string
  motivo: string
  diasSuspension?: number
  documentoId?: string | null
  notas?: string
}): Promise<Resultado<{ id: string }>> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para registrar amonestaciones' }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  const diasSuspension = datos.diasSuspension ?? 0
  const documentoId = datos.documentoId?.trim() || null

  const valido = validarAmonestacion({
    tipo: datos.tipo,
    fecha: datos.fecha,
    motivo: datos.motivo,
    diasSuspension,
    documentoId,
  })
  if (!valido.ok) {
    const mensajes: Record<string, string> = {
      sin_fecha: 'Falta la fecha de la amonestación',
      sin_motivo: 'Escribí el motivo: es lo que sostiene la amonestación',
      falta_constancia: 'Una amonestación escrita o una suspensión necesita su constancia adjunta. ' +
        'En Honduras es el documento el que la sostiene.',
      suspension_sin_dias: 'Una suspensión tiene que decir de cuántos días',
      dias_sin_suspension: 'Sólo una suspensión lleva días. Cambiá el tipo o dejá los días en cero.',
    }
    return { ok: false, error: mensajes[valido.motivo] ?? 'La amonestación no es válida' }
  }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const db = clienteConAmbito(ambito)
  // El alcance recorta de qué PERSONAS, no de qué EMPRESAS: sin esta lectura un admin con alcance
  // 'todos' amonestaría a alguien de otra empresa con la empresa que tiene activa.
  const colaborador = await empresaDelColaborador(db, datos.employeeId)
  if (!colaborador.ok) return colaborador

  const { data, error } = await db.insertar('rrhh_amonestaciones', {
    employee_id: datos.employeeId,
    tipo: datos.tipo,
    fecha: datos.fecha,
    motivo: datos.motivo.trim(),
    dias_suspension: diasSuspension,
    documento_id: documentoId,
    registrado_por_email: email,
    notas: datos.notas?.trim() ?? '',
  })

  const creada = data[0] as { id: string } | undefined
  if (error || !creada) {
    return { ok: false, error: `No se pudo registrar la amonestación: ${error ?? 'sin datos'}` }
  }

  revalidar()
  return { ok: true, id: creada.id }
}

/**
 * Guarda el descargo: lo que dijo la persona.
 *
 * Lo puede escribir RRHH transcribiéndolo, o la propia persona desde el portal. Las dos vías, por el
 * mismo motivo que las solicitudes de vacaciones se habilitaron por las dos: hay gente que va a usar
 * el portal y gente que va a contestar de palabra.
 *
 * Un expediente con una sola versión de los hechos es la mitad que un juzgado va a pedir.
 */
export async function registrarDescargo(id: string, texto: string): Promise<Resultado> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  const amonestacion = await getAmonestacion(ambito, id)
  if (!amonestacion) return { ok: false, error: 'Esa amonestación no existe' }
  if (!alcanzaA(alcance, amonestacion.employee_id)) {
    return { ok: false, error: 'Esa amonestación está fuera de tu alcance' }
  }

  const correo = await correoDe(ambito, amonestacion.employee_id)
  const esLaPersona = !!correo && normalizarEmail(correo) === normalizarEmail(email)
  if (!perms.canEdit && !esLaPersona) {
    return { ok: false, error: 'Sólo RRHH o la persona amonestada pueden escribir el descargo' }
  }

  if (!texto.trim()) return { ok: false, error: 'El descargo está vacío' }

  const error = await clienteConAmbito(ambito).escribir(
    'rrhh_amonestaciones',
    id,
    { descargo: texto.trim(), descargo_el: new Date().toISOString() },
    'La amonestación',
  )

  if (error) return { ok: false, error: `No se pudo guardar el descargo: ${error}` }

  revalidar()
  return { ok: true }
}

/**
 * Borra una amonestación registrada por error. Sólo con `canDelete`, o sea el admin de RRHH.
 *
 * No se "anula" como una incapacidad porque no tiene efectos colaterales que revertir: no mueve días
 * ni dinero. Lo que sí tiene es peso en un expediente, y por eso el permiso es el más alto.
 */
export async function eliminarAmonestacion(id: string): Promise<Resultado> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canDelete) return { ok: false, error: 'No tenés permiso para borrar amonestaciones' }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const amonestacion = await getAmonestacion(ambito, id)
  if (!amonestacion) return { ok: false, error: 'Esa amonestación no existe' }
  if (!alcanzaA(alcance, amonestacion.employee_id)) {
    return { ok: false, error: 'Esa amonestación está fuera de tu alcance' }
  }

  const error = await clienteConAmbito(ambito).borrar('rrhh_amonestaciones', id, 'La amonestación')
  if (error) return { ok: false, error: `No se pudo borrar: ${error}` }

  revalidar()
  return { ok: true }
}
