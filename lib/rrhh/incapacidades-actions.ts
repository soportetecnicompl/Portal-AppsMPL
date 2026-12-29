'use server'
import { fechaEnHonduras } from '@/lib/fechas'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA } from './alcance'
import { empresaDelColaborador } from './empresa-del-colaborador'
import { miColaboradorId, requireRrhhPerms } from './guard'
import {
  TIPOS_INCAPACIDAD, TIPOS_INCAPACIDAD_OFRECIDOS, diasDeIncapacidad, transicionIncapacidadValida, validarReporte,
  type TipoIncapacidad,
} from './incapacidades'
import { puedeEditarIncapacidad } from './edicion'
import { getIncapacidad } from './incapacidades-server'
import { getFeriados } from './solicitudes'
import { notificar } from './notificaciones-server'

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
 * ── En consolidado NINGUNA de estas acciones escribe ──
 * Ni siquiera las que modifican un caso ya existente (confirmar, editar, anular): la franja del
 * consolidado dice «solo lectura». Cada acción llama a `motivoSinEmpresaActiva` después del guard y
 * de las validaciones puras, y ANTES de leer o escribir nada.
 *
 * ── Todo va por `clienteConAmbito`, y los días llevan la empresa del CASO ──
 * El caso y sus días son de la misma empresa, siempre: una incapacidad que genera una ausencia de
 * otra empresa es el cruce que este incremento existe para impedir. El caso se crea con la empresa
 * del ámbito y los días con la empresa que devolvió ese alta (o la de la fila leída, al confirmar,
 * editar y reparar); `upsertarEnEmpresa` comprueba además que esa empresa esté en el ámbito.
 * Las escrituras van con `escribir`, `borrarDonde` e `insertar`, que cuentan filas o acotan: un
 * `update` acotado que no toca ninguna fila devuelve `error: null` y se leería como éxito.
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

const TIPOS = TIPOS_INCAPACIDAD

/** Los estados que ocupan días de una persona. Una anulada ya los devolvió. */
const OCUPAN_DIAS = ['reportada', 'registrada']

/** La clave de `rrhh_ausencias` por la que el alta de los días es idempotente. */
const DIAS_CONFLICTO = { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true } as const

/**
 * ¿Esta persona ya tiene otro caso vigente que comparta días con este rango?
 *
 * Se comprueba contra 'reportada' Y 'registrada', no sólo contra la segunda: dos reportes del
 * mismo período se convertirían, al confirmarse, en dos casos peleándose las mismas filas de
 * `rrhh_ausencias` (que tiene `unique (employee_id, fecha, tipo)`). El segundo quedaría incompleto
 * para siempre. Vale más rechazarlo temprano, con el caso que estorba a la vista.
 */
async function choqueDeFechas(
  db: ClienteConAmbito,
  employeeId: string,
  desde: string,
  hasta: string,
  excluirId?: string,
): Promise<{ desde: string; hasta: string; estado: string } | null> {
  // Dos rangos se solapan si cada uno empieza antes de que el otro termine: `desde <= hasta` y
  // `hasta >= desde`, ambos inclusivos. El cliente no expone `lte`/`gte`, así que se escriben como
  // la negación del borde contrario (`not … gt` / `not … lt`), igual que los rangos de ausencias.
  let q = db.tabla('rrhh_incapacidades', 'id,desde,hasta,estado')
    .eq('employee_id', employeeId)
    .in('estado', OCUPAN_DIAS)
    .not('desde', 'gt', hasta)
    .not('hasta', 'lt', desde)
  if (excluirId) q = q.neq('id', excluirId)

  const { data, error } = await q.limit(1)
  if (error) throw new Error(`No se pudo comprobar si hay otra incapacidad: ${error.message}`)
  return ((data ?? []) as unknown as { desde: string; hasta: string; estado: string }[])[0] ?? null
}

/**
 * Materializa los días hábiles del caso en `rrhh_ausencias`, en la empresa del caso. Idempotente.
 *
 * ── Los días sueltos se ADOPTAN, y ya no con un `DO UPDATE` ──
 * Si la persona ya tenía ese día registrado como incapacidad suelta —sin caso, como los que dejó
 * `registrarAusenciaDirecta` antes de que existiera esta tabla— ignorarlo dejaría el caso con menos
 * días para siempre, marcado como incompleto sin forma de arreglarlo. Adoptarlo es el mismo hecho,
 * ahora con su caso colgado.
 *
 * Antes eso lo hacía el propio upsert (`DO UPDATE`). Ya no puede: el cliente con ámbito solo acepta
 * `ignoreDuplicates` (ver `upsertarEnEmpresa`), porque un `DO UPDATE` no tiene WHERE de ámbito y la
 * clave de conflicto no lleva `empresa_id`: pisaría una fila de OTRA empresa con la misma clave y
 * además le reescribiría la empresa. Ahora son dos pasos: el alta idempotente de los días que
 * faltan, y después LEER los días sueltos del rango (acotado por el ámbito) y colgarlos del caso uno
 * por uno con `escribir`, que cuenta filas.
 *
 * Solo se adoptan los que NO cuelgan de ningún caso. Uno que ya pertenece a OTRO caso no se toca:
 * `registrarIncapacidad` no deja solaparse, y robarle el día a un caso ajeno lo dejaría incompleto.
 */
async function asegurarDias(
  db: ClienteConAmbito,
  empresaId: string,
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

  const errorAlta = await db.upsertarEnEmpresa(
    'rrhh_ausencias',
    empresaId,
    conteo.fechasHabiles.map(fecha => ({
      employee_id: employeeId,
      fecha,
      tipo: 'incapacidad',
      origen: 'directa',
      incapacidad_id: incapacidadId,
      registrado_por_email: email,
    })),
    DIAS_CONFLICTO,
  )
  if (errorAlta) {
    return { ok: false, error: `No se pudieron registrar los días de la incapacidad: ${errorAlta}` }
  }

  // Los días sueltos de este rango (los que `DO NOTHING` dejó como estaban) pasan a colgar del caso.
  const { data, error: errorLectura } = await db
    .tabla('rrhh_ausencias', 'id,fecha,incapacidad_id')
    .eq('employee_id', employeeId)
    .eq('tipo', 'incapacidad')
    .not('fecha', 'lt', desde)
    .not('fecha', 'gt', hasta)
  if (errorLectura) {
    return { ok: false, error: `No se pudieron leer los días de la incapacidad: ${errorLectura.message}` }
  }

  const habiles = new Set(conteo.fechasHabiles)
  const sueltos = ((data ?? []) as unknown as { id: string; fecha: string; incapacidad_id: string | null }[])
    .filter(d => d.incapacidad_id === null && habiles.has(d.fecha))
  for (const dia of sueltos) {
    const errorAdopcion = await db.escribir(
      'rrhh_ausencias', dia.id, { incapacidad_id: incapacidadId }, `El día ${dia.fecha}`,
    )
    if (errorAdopcion) {
      return { ok: false, error: `No se pudieron registrar los días de la incapacidad: ${errorAdopcion}` }
    }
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
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para registrar incapacidades' }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  if (!TIPOS_INCAPACIDAD_OFRECIDOS.includes(datos.tipo)) return { ok: false, error: 'Tipo de incapacidad no válido' }
  if (!datos.desde || !datos.hasta) return { ok: false, error: 'Faltan las fechas de la incapacidad' }
  if (datos.hasta < datos.desde) {
    return { ok: false, error: 'La fecha de fin es anterior a la de inicio' }
  }
  if (datos.diasBoleta !== null && (!Number.isInteger(datos.diasBoleta) || datos.diasBoleta <= 0)) {
    return { ok: false, error: 'Los días de la boleta tienen que ser un número entero mayor que cero' }
  }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const db = clienteConAmbito(ambito)
  // El alcance recorta de qué PERSONAS, no de qué EMPRESAS: sin esta lectura un admin con alcance
  // 'todos' registraría la incapacidad de alguien de otra empresa con la empresa que tiene activa.
  const colaborador = await empresaDelColaborador(db, datos.employeeId)
  if (!colaborador.ok) return colaborador

  const choque = await choqueDeFechas(db, datos.employeeId, datos.desde, datos.hasta)
  if (choque) {
    return {
      ok: false,
      error: `Esta persona ya tiene una incapacidad ${choque.estado} del ${choque.desde} al ` +
        `${choque.hasta}, y las dos comparten días. Anulá esa o ajustá las fechas.`,
    }
  }

  const { data, error, empresa } = await db.insertar('rrhh_incapacidades', {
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

  const creada = data[0] as { id: string } | undefined
  if (error || !creada) {
    return { ok: false, error: `No se pudo registrar la incapacidad: ${error ?? 'sin datos'}` }
  }
  const id = creada.id

  // Los días llevan la empresa en la que se acaba de crear el caso: la misma, por construcción.
  const dias = await asegurarDias(db, empresa, id, datos.employeeId, datos.desde, datos.hasta, email)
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
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para editar incapacidades' }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const caso = await getIncapacidad(ambito, id)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (caso.estado === 'anulada') {
    return { ok: false, error: 'Esa incapacidad está anulada: sus días se revirtieron a propósito' }
  }
  // Una reportada no tiene días porque todavía no la confirmó nadie. "Completarlos" acá las
  // materializaría saltándose la confirmación, que es justo lo que separa un aviso de un hecho.
  if (caso.estado === 'reportada') {
    return {
      ok: false,
      error: 'Esa incapacidad está reportada y todavía no se confirmó: sus días aparecen al ' +
        'confirmarla, no antes',
    }
  }

  const r = await asegurarDias(
    clienteConAmbito(ambito), caso.empresa_id, id, caso.employee_id, caso.desde, caso.hasta, email,
  )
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
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para anular incapacidades' }

  // El CHECK de la base también lo exige. Acá se comprueba para dar un mensaje en vez de un error
  // de constraint, que es lo que vería la persona si sólo confiáramos en la base.
  if (!motivo.trim()) {
    return { ok: false, error: 'Escribí por qué se anula: queda en el registro' }
  }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const caso = await getIncapacidad(ambito, id)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (caso.estado === 'anulada') return { ok: true, diasRevertidos: 0 }

  const db = clienteConAmbito(ambito)

  // Por `incapacidad_id` y acotado por la empresa del ámbito: toca solo los días de ESTE caso.
  const errorDias = await db.borrarDonde('rrhh_ausencias', { incapacidad_id: id })
  if (errorDias) {
    return { ok: false, error: `No se pudieron revertir los días: ${errorDias}` }
  }

  // `escribir` cuenta las filas: un caso que el ámbito no alcanza no se da por anulado.
  const error = await db.escribir('rrhh_incapacidades', id, {
    estado: 'anulada',
    anulado_por_email: email,
    anulado_en: new Date().toISOString(),
    motivo_anulacion: motivo.trim(),
  }, 'Esa incapacidad')

  if (error) {
    return {
      ok: false,
      error: `Los días se revirtieron pero la incapacidad no quedó anulada: ${error}. ` +
        `Volvé a intentarlo.`,
    }
  }

  // Solo avisa si era un pendiente (reportada): anular una ya registrada no lo era. El motivo de la
  // anulación no viaja: el aviso lleva solo el resultado.
  if (caso.estado === 'reportada') {
    after(() => notificar({
      aviso: { tipo: 'incapacidad_resuelta', resultado: 'anulada' },
      referenciaId: id,
      sujetoEmployeeId: caso.employee_id,
      actorEmail: email,
      ambito,
      solicitanteEmail: caso.registrado_por_email,
    }))
  }

  revalidar()
  return { ok: true, diasRevertidos: caso.diasRegistrados }
}

/**
 * El colaborador reporta SU PROPIA incapacidad.
 *
 * ── Por qué es una acción aparte y no `registrarIncapacidad` con otro permiso ──
 * Porque no hace lo mismo. `registrarIncapacidad` materializa los días en `rrhh_ausencias`, que es
 * el contrato con la planilla: cada fila es un día que se va a pagar o descontar de una manera
 * concreta. Esta acción NO los materializa. Deja el caso en 'reportada' —visible para RRHH, con
 * su índice parcial— y los días aparecen al confirmar, cuando alguien ya vio la boleta.
 *
 * Dejar que un formulario mueva la planilla sin que nadie mire el papel sería el error caro de
 * este módulo, y la única forma de no cometerlo es que el camino del colaborador no pase por ahí.
 *
 * ── El employee_id no se recibe: se resuelve del correo de la sesión ──
 * Un parámetro `employeeId` acá sería un endpoint HTTP público donde reportar la incapacidad de
 * otra persona: no basta con que la interfaz mande el propio. Se resuelve con `miColaboradorId`,
 * así que el único caso que se puede crear por esta vía es el de quien está autenticado.
 *
 * ── Y el diagnóstico no se recibe ──
 * Ver `ReporteIncapacidad` en lib/rrhh/incapacidades.ts. Este formulario existe para avisar, no
 * para escribir un dato de salud en una fila que después lee quien administra el módulo.
 */
export async function reportarIncapacidad(datos: {
  tipo: TipoIncapacidad
  desde: string
  hasta: string
  diasBoleta: number | null
  medico?: string
  centroMedico?: string
  notas?: string
}): Promise<Resultado<{ id: string }>> {
  const { email, ambito, perms } = await requireRrhhPerms()
  // El auditor solo lee. Todos los demás —colaborador, jefatura— avisan de SU incapacidad.
  if (!perms.canCreate) return { ok: false, error: 'Tu rol no puede reportar incapacidades' }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const db = clienteConAmbito(ambito)

  const employeeId = await miColaboradorId(email)
  if (!employeeId) {
    return {
      ok: false,
      error: `Tu usuario (${email}) no está vinculado a un colaborador del padrón, así que no hay ` +
        `a quién asociarle la incapacidad. Pedile a RRHH que lo vincule.`,
    }
  }

  const reporte = {
    tipo: datos.tipo,
    desde: datos.desde,
    hasta: datos.hasta,
    diasBoleta: datos.diasBoleta,
    medico: datos.medico?.trim() ?? '',
    centroMedico: datos.centroMedico?.trim() ?? '',
    notas: datos.notas?.trim() ?? '',
  }

  // El "hoy" lo pone el SERVIDOR. Con la fecha del navegador, adelantar el reloj de la máquina
  // dejaría reportar una incapacidad que todavía no empezó.
  const v = validarReporte(reporte, fechaEnHonduras())
  if (!v.ok) return { ok: false, error: v.error }

  // La fila queda en la empresa de la PERSONA, que tiene que ser la activa: si no, no se reporta.
  const colaborador = await empresaDelColaborador(db, employeeId)
  if (!colaborador.ok) return colaborador

  let choque
  try {
    choque = await choqueDeFechas(db, employeeId, reporte.desde, reporte.hasta)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo comprobar el traslape' }
  }
  if (choque) {
    return {
      ok: false,
      error: `Ya tenés una incapacidad ${choque.estado} del ${choque.desde} al ${choque.hasta}, y ` +
        `las dos comparten días. Si son la misma, no hace falta reportarla otra vez.`,
    }
  }

  const { data, error } = await db.insertar('rrhh_incapacidades', {
    employee_id: employeeId,
    tipo: reporte.tipo,
    desde: reporte.desde,
    hasta: reporte.hasta,
    dias_boleta: reporte.diasBoleta,
    // El diagnóstico queda vacío a propósito: esta vía no lo pide.
    diagnostico: '',
    medico: reporte.medico,
    centro_medico: reporte.centroMedico,
    estado: 'reportada',
    registrado_por_email: email,
    notas: reporte.notas,
  })

  const creada = data[0] as { id: string } | undefined
  if (error || !creada) {
    return { ok: false, error: `No se pudo reportar la incapacidad: ${error ?? 'sin datos'}` }
  }

  const id = creada.id
  // Después de responder y sin texto libre: ni tipo, ni fechas, ni notas. Es un dato de salud, y
  // el correo solo dice que hay una pendiente. `notificar` nunca lanza.
  after(() => notificar({
    aviso: { tipo: 'incapacidad_nueva' },
    referenciaId: id,
    sujetoEmployeeId: employeeId,
    actorEmail: email,
    ambito,
  }))
  revalidar()
  return { ok: true, id }
}

/**
 * RRHH confirma una incapacidad reportada: recién acá aparecen sus días.
 *
 * ── El orden lo elige cómo falla ──
 * Primero el ESTADO, después los días. Al revés quedarían días materializados colgando de un caso
 * todavía 'reportada': la planilla los contaría como ausencia de algo que nadie confirmó, y nada
 * en la pantalla lo diría. En este orden, si se corta en medio queda una 'registrada' sin días —
 * que la lista marca como incompleta y `repararDias` termina. Entre dos formas de fallar, se elige
 * la que se ve.
 *
 * ── Se vuelve a comprobar el traslape ──
 * Entre el reporte y la confirmación pueden pasar días, y en el medio alguien pudo registrarle
 * otra incapacidad que pise las mismas fechas. `asegurarDias` no pisa nada (da de alta con
 * `ignoreDuplicates` y solo adopta los días sueltos), así que no le quita los días al otro caso;
 * pero sin esta comprobación ESTE quedaría con menos días de los que le corresponden, marcado como
 * incompleto, y repararlo sería quitárselos al otro.
 */
export async function confirmarIncapacidad(
  id: string,
  ajustes?: { diagnostico?: string; boletaDocumentoId?: string | null },
): Promise<Resultado<{ dias: number }>> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para confirmar incapacidades' }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const caso = await getIncapacidad(ambito, id)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  // La máquina de estados, no un `if` suelto: 'registrada' → 'registrada' se responde "ya estaba"
  // y 'anulada' → 'registrada' se rechaza, sin que esta función tenga que enumerar los casos.
  if (caso.estado === 'registrada') return { ok: true, dias: caso.diasRegistrados }
  if (!transicionIncapacidadValida(caso.estado, 'registrada')) {
    return {
      ok: false,
      error: `Esa incapacidad está ${caso.estado} y no se puede confirmar. Si volvió a haber una, ` +
        `registrala de nuevo.`,
    }
  }

  const db = clienteConAmbito(ambito)
  let choque
  try {
    choque = await choqueDeFechas(db, caso.employee_id, caso.desde, caso.hasta, id)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo comprobar el traslape' }
  }
  if (choque) {
    return {
      ok: false,
      error: `Desde que se reportó, esta persona quedó con otra incapacidad ${choque.estado} del ` +
        `${choque.desde} al ${choque.hasta}, y comparten días. Resolvé cuál vale antes de confirmar.`,
    }
  }

  const error = await db.escribir('rrhh_incapacidades', id, {
    estado: 'registrada',
    confirmado_por_email: email,
    confirmado_en: new Date().toISOString(),
    // El diagnóstico entra ACÁ y no en el reporte: lo escribe quien tiene la boleta delante.
    // `undefined` no pisa lo que hubiera.
    ...(ajustes?.diagnostico !== undefined ? { diagnostico: ajustes.diagnostico.trim() } : {}),
    ...(ajustes?.boletaDocumentoId !== undefined
      ? { boleta_documento_id: ajustes.boletaDocumentoId?.trim() || null }
      : {}),
  }, 'Esa incapacidad, todavía reportada,', {
    // Sólo si sigue reportada: si otra pestaña la confirmó o la anuló mientras tanto, esto no
    // pisa nada —cero filas tocadas es error—. Sin el filtro, dos confirmaciones simultáneas
    // pasarían las dos.
    estado: 'reportada',
  })

  if (error) {
    return { ok: false, error: `No se pudo confirmar la incapacidad: ${error}` }
  }

  const dias = await asegurarDias(db, caso.empresa_id, id, caso.employee_id, caso.desde, caso.hasta, email)
  if (!dias.ok) {
    return {
      ok: false,
      error: `${dias.error}. La incapacidad quedó confirmada, pero sin sus días: abrila y usá ` +
        `"completar días".`,
    }
  }

  // Pasó de reportada a registrada en esta llamada (el "ya estaba" salió antes). Solo el resultado.
  after(() => notificar({
    aviso: { tipo: 'incapacidad_resuelta', resultado: 'confirmada' },
    referenciaId: id,
    sujetoEmployeeId: caso.employee_id,
    actorEmail: email,
    ambito,
    solicitanteEmail: caso.registrado_por_email,
  }))

  revalidar()
  return { ok: true, dias: dias.dias }
}

/**
 * Modifica una incapacidad: sus fechas, su tipo o sus datos de boleta.
 *
 * Es la gemela de `editarSolicitud`, con el mismo corte: mientras está REPORTADA la corrige quien
 * la reportó —todavía no materializó días—, y una vez REGISTRADA sólo RRHH y con motivo escrito,
 * porque sus días ya están en `rrhh_ausencias` y la planilla los cuenta.
 *
 * ── Lo que cambia respecto de la solicitud ──
 * Una incapacidad no consume saldo de vacaciones, así que no hay nada que revalidar ahí. Lo que sí
 * hay que volver a comprobar es el TRASLAPE: mover las fechas puede meterla encima de otro caso, y
 * `asegurarDias` no le quita sus días (los de otro caso no se adoptan), así que sin esta comprobación
 * esta quedaría con menos días de los que le corresponden y marcada como incompleta.
 * Se excluye el propio id — si no, el caso chocaría consigo mismo.
 *
 * ── El diagnóstico ──
 * Se acepta sólo si viene, y sólo lo manda la pantalla de RRHH. Quien reporta la suya no tiene ese
 * campo (ver `ReporteIncapacidad`): el dato de salud entra con la boleta, no por un formulario.
 * `undefined` no pisa lo que hubiera — pasar `''` sí lo borra, que es como se corrige un error.
 */
export async function editarIncapacidad(
  id: string,
  datos: {
    tipo: TipoIncapacidad
    desde: string
    hasta: string
    diasBoleta: number | null
    medico?: string
    centroMedico?: string
    notas?: string
    diagnostico?: string
    /** Obligatorio si la incapacidad ya está registrada. Queda en el registro. */
    justificacion?: string
  },
): Promise<Resultado<{ dias: number }>> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const caso = await getIncapacidad(ambito, id)
  if (!caso) return { ok: false, error: 'Esa incapacidad no existe' }
  if (!alcanzaA(alcance, caso.employee_id)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  // "Propia" es de quien la REPORTÓ. Con alcance 'todos' cualquier fila le alcanza a RRHH, y eso
  // no la vuelve suya — la distinción es la misma que en editarSolicitud.
  const permiso = puedeEditarIncapacidad(caso.estado, {
    esPropia: caso.registrado_por_email === email,
    canEdit: perms.canEdit,
  })
  if (!permiso.ok) return { ok: false, error: permiso.explicacion }

  const justificacion = (datos.justificacion ?? '').trim()
  if (permiso.requiereJustificacion && !justificacion) {
    return {
      ok: false,
      error: 'Escribí por qué se modifica: esta incapacidad ya está registrada y sus días están en ' +
        'la planilla, así que el cambio queda registrado con tu nombre.',
    }
  }

  // El tipo que ya tenía se conserva aunque hoy no se ofrezca (maternidad): editar las fechas no obliga a
  // reclasificar un caso viejo. Cambiar HACIA uno que no se ofrece, no.
  if (!TIPOS.includes(datos.tipo) || (datos.tipo !== caso.tipo && !TIPOS_INCAPACIDAD_OFRECIDOS.includes(datos.tipo))) {
    return { ok: false, error: 'Tipo de incapacidad no válido' }
  }
  if (!datos.desde || !datos.hasta) return { ok: false, error: 'Faltan las fechas de la incapacidad' }
  if (datos.hasta < datos.desde) {
    return { ok: false, error: 'La fecha de fin es anterior a la de inicio' }
  }
  if (datos.diasBoleta !== null && (!Number.isInteger(datos.diasBoleta) || datos.diasBoleta <= 0)) {
    return { ok: false, error: 'Los días de la boleta tienen que ser un número entero mayor que cero' }
  }

  const db = clienteConAmbito(ambito)
  let choque
  try {
    choque = await choqueDeFechas(db, caso.employee_id, datos.desde, datos.hasta, id)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo comprobar el traslape' }
  }
  if (choque) {
    return {
      ok: false,
      error: `Con esas fechas se traslaparía con otra incapacidad ${choque.estado} del ` +
        `${choque.desde} al ${choque.hasta}. Ajustá el rango o resolvé la otra primero.`,
    }
  }

  const eraRegistrada = caso.estado === 'registrada'

  const error = await db.escribir('rrhh_incapacidades', id, {
    tipo: datos.tipo,
    desde: datos.desde,
    hasta: datos.hasta,
    dias_boleta: datos.diasBoleta,
    medico: datos.medico?.trim() ?? caso.medico,
    centro_medico: datos.centroMedico?.trim() ?? caso.centro_medico,
    notas: datos.notas?.trim() ?? caso.notas,
    ...(datos.diagnostico !== undefined ? { diagnostico: datos.diagnostico.trim() } : {}),
    ...(justificacion
      ? {
          modificado_por_email: email,
          modificado_en: new Date().toISOString(),
          motivo_modificacion: justificacion,
        }
      : {}),
  }, 'Esa incapacidad')

  if (error) return { ok: false, error: `No se pudo modificar la incapacidad: ${error}` }

  // Una reportada no tiene días y no debe tenerlos: acá termina.
  if (!eraRegistrada) {
    revalidar()
    return { ok: true, dias: 0 }
  }

  // Los días viejos ya no corresponden al rango nuevo. Se borran por `incapacidad_id`, que toca
  // sólo los de este caso, y se vuelven a materializar. El estado ya está guardado, así que si se
  // corta acá el caso queda marcado como incompleto y `repararDias` lo termina.
  const errorBorrado = await db.borrarDonde('rrhh_ausencias', { incapacidad_id: id })
  if (errorBorrado) {
    return { ok: false, error: `No se pudieron revertir los días viejos: ${errorBorrado}` }
  }

  const dias = await asegurarDias(db, caso.empresa_id, id, caso.employee_id, datos.desde, datos.hasta, email)
  if (!dias.ok) {
    return {
      ok: false,
      error: `${dias.error}. Las fechas quedaron guardadas pero sin sus días: abrí la incapacidad ` +
        `y usá "completar días".`,
    }
  }

  revalidar()
  return { ok: true, dias: dias.dias }
}
