'use server'
import { fechaEnHonduras } from '@/lib/fechas'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { motivoSinEmpresaActiva, type Ambito } from '@/lib/empresas/ambito'
import { alcanzaA, type Alcance } from './alcance'
import { miColaboradorId, requireRrhhPerms } from './guard'
import { mensajeSinFilas } from '@/lib/empresas/escritura'
import { capturaPorUnaEtapa } from './permisos-guiado/etapas'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { empresaDelColaborador } from './empresa-del-colaborador'
import { puedeAccionar, type EstadoSolicitud, type TipoSolicitable } from './estados-solicitud'
import { validarAnticipacion } from './anticipacion'
import { getPoliticaAnticipacion } from './politicas'
import { puedeEditarSolicitud } from './edicion'
import { periodosDe } from './saldo'
import { getDisponible } from './saldo-server'
import { getFeriados, getSolicitud } from './solicitudes'
import { choqueDeAusencias, diasDelRango, mensajeSaldoInsuficiente } from './solicitudes-reglas-server'
import { notificar } from './notificaciones-server'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Una solicitud guiada (`flujo = 2`) se resuelve por etapas en `permisos-guiado/etapas-actions.ts`.
 * Esta vía es de una etapa: si la aceptara, una jefatura la aprobaría del todo saltándose a RRHH.
 * Solo acepta `flujo === 1`: una fila sin la columna (o con otro valor) se rechaza, falla cerrado.
 */
const POR_ETAPAS = 'Esta solicitud se resuelve por etapas: usa los botones de su etapa.'

/** Los tipos que consumen saldo de vacaciones. Los permisos no lo consumen. */
const CONSUME_SALDO = new Set(['vacaciones'])

const SALDO_NO_CALCULADO =
  'No se pudo calcular el saldo de vacaciones, así que no se puede validar la solicitud. Inténtalo de nuevo en un momento.'

/**
 * El saldo disponible para VALIDAR una solicitud. `getDisponible` lanza si una de sus lecturas falla
 * (un saldo calculado a medias saldría inflado), y acá eso sale como un `{ ok: false }` con un mensaje
 * que se entiende, no como una explosión genérica. NO deja seguir: si no se puede saber el saldo no se
 * puede validar, y aprobar o crear a ciegas es justo lo que el `throw` existe para evitar.
 */
async function disponibleParaValidar(
  ambito: Ambito, alcance: Alcance, employeeId: string, hoy: string,
): Promise<{ ok: true; disponible: number } | { ok: false; error: string }> {
  try {
    return { ok: true, disponible: await getDisponible(ambito, alcance, employeeId, hoy) }
  } catch (e) {
    // Sin datos de nadie: solo el mensaje de la lectura que falló.
    console.error('[solicitudes] no se pudo calcular el saldo para validar:', e instanceof Error ? e.message : 'error desconocido')
    return { ok: false, error: SALDO_NO_CALCULADO }
  }
}

/** Lo que esta vía ya no captura (ver `capturaPorUnaEtapa`) se pide por la pantalla guiada. */
const A_NUEVA_SOLICITUD =
  'Esta solicitud se pide con el botón "Nueva solicitud" de Vacaciones y Permisos, para que pase por el jefe.'

/**
 * Solicitudes de vacaciones y permisos.
 *
 * Cada acción llama al guard antes de tocar la base: una server action es un endpoint HTTP y el
 * layout no la protege.
 */

/**
 * En consolidado NINGUNA de estas acciones escribe, ni siquiera las que modifican una solicitud ya
 * existente (aprobar, editar): la franja del consolidado dice «solo lectura» y es la misma que ven
 * IT Manager y RRHH. Cada acción llama a `motivoSinEmpresaActiva` ANTES de leer o calcular nada.
 */

const AUSENCIA_CONFLICTO = { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true } as const

// `diasDelRango` (días hábiles y feriados) vive en `solicitudes-reglas-server.ts`: lo comparten
// estas acciones y las de los permisos guiados.

/**
 * La anticipación mínima, leída de la política y aplicada.
 *
 * Vive acá y no dentro de cada acción porque hay DOS caminos para fijar las fechas de una
 * solicitud —crearla y editarla— y un mínimo que sólo cuida el primero no es un mínimo: bastaría
 * pedir para dentro de un mes y mover la fecha a mañana.
 *
 * `hoy` sale del servidor. Si viniera del navegador, cambiar el reloj de la máquina alcanzaría
 * para saltarse la regla.
 */
async function revisarAnticipacion(
  datos: { tipo: TipoSolicitable; desde: string; excepcionAnticipacion?: string },
  canApprove: boolean,
): Promise<{ ok: true; excepcion: string } | { ok: false; error: string }> {
  const [politica, { fechas: feriados }] = await Promise.all([
    getPoliticaAnticipacion(),
    getFeriados(),
  ])

  return validarAnticipacion({
    tipo: datos.tipo,
    desde: datos.desde,
    hoy: fechaEnHonduras(),
    politica,
    feriados,
    puedeExceptuar: canApprove,
    justificacion: datos.excepcionAnticipacion,
  })
}

export async function crearSolicitud(datos: {
  employeeId: string
  tipo: TipoSolicitable
  desde: string
  hasta: string
  motivo: string
  /** Motivo para saltarse la anticipación mínima. Sólo lo puede usar quien aprueba. */
  excepcionAnticipacion?: string
}): Promise<Resultado<{ id: string }>> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para crear solicitudes' }
  // Lo propio, y vacaciones/Home Office sin canEdit, van por "Nueva solicitud" (con jefe y etapas).
  const propia = (await miColaboradorId(email)) === datos.employeeId
  if (!capturaPorUnaEtapa({ tipo: datos.tipo, canEdit: perms.canEdit, canApprove: perms.canApprove, propia })) {
    return { ok: false, error: A_NUEVA_SOLICITUD }
  }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  if (datos.hasta < datos.desde) {
    return { ok: false, error: 'La fecha de fin no puede ser anterior a la de inicio' }
  }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const db = clienteConAmbito(ambito)
  const colaborador = await empresaDelColaborador(db, datos.employeeId)
  if (!colaborador.ok) return colaborador

  const rango = await diasDelRango(datos.desde, datos.hasta)
  if (!rango.ok) return rango

  const choque = await choqueDeAusencias({ ambito, employeeId: datos.employeeId, tipo: datos.tipo, fechas: rango.fechas })
  if (!choque.ok) return choque

  const anticipacion = await revisarAnticipacion(datos, perms.canApprove)
  if (!anticipacion.ok) return { ok: false, error: anticipacion.error }

  if (CONSUME_SALDO.has(datos.tipo)) {
    const hoy = fechaEnHonduras()
    const saldo = await disponibleParaValidar(ambito, alcance, datos.employeeId, hoy)
    if (!saldo.ok) return saldo
    const disponible = saldo.disponible
    if (rango.dias > disponible) {
      return {
        ok: false,
        error: mensajeSaldoInsuficiente(rango.dias, disponible),
      }
    }
  }

  // La empresa la pone el ámbito, no los datos: `insertar` pisa cualquier `empresa_id` que viniera.
  const { data, error } = await db.insertar('rrhh_solicitudes', {
    employee_id: datos.employeeId,
    tipo: datos.tipo,
    estado: 'pendiente',
    desde: datos.desde,
    hasta: datos.hasta,
    dias_habiles: rango.dias,
    motivo: datos.motivo.trim(),
    excepcion_anticipacion: anticipacion.excepcion,
    solicitante_email: email,
  })

  const id = (data[0] as { id: string } | undefined)?.id
  if (error || !id) {
    return { ok: false, error: `No se pudo crear la solicitud: ${error ?? 'sin datos'}` }
  }
  // Después de responder y sin texto libre (nada del motivo): `notificar` nunca lanza, así que un
  // correo que no sale no toca el resultado de la solicitud ya creada.
  after(() => notificar({
    aviso: { tipo: 'solicitud_nueva', tipoAusencia: datos.tipo, desde: datos.desde, hasta: datos.hasta },
    referenciaId: id,
    sujetoEmployeeId: datos.employeeId,
    actorEmail: email,
    ambito,
  }))
  revalidar()
  return { ok: true, id }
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
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const solicitud = await getSolicitud(ambito, alcance, solicitudId)
  if (!solicitud) return { ok: false, error: 'La solicitud no existe o está fuera de tu alcance' }
  if (solicitud.flujo !== 1) return { ok: false, error: POR_ETAPAS }

  const decision = puedeAccionar(solicitud, siguiente, {
    email,
    canApprove: perms.canApprove,
    canEdit: perms.canEdit,
    employeeId: await miColaboradorId(email),
  })
  if (!decision.ok) return { ok: false, error: decision.error }

  const db = clienteConAmbito(ambito)
  const hoy = fechaEnHonduras()

  if (siguiente === 'aprobada') {
    const rango = await diasDelRango(solicitud.desde, solicitud.hasta)
    if (!rango.ok) return rango

    // Entre pedirla y aprobarla pudo aprobarse otra para los mismos días.
    const choque = await choqueDeAusencias({
      ambito, employeeId: solicitud.employee_id, tipo: solicitud.tipo, fechas: rango.fechas, exceptoSolicitudId: solicitud.id,
    })
    if (!choque.ok) return choque

    if (CONSUME_SALDO.has(solicitud.tipo)) {
      const saldo = await disponibleParaValidar(ambito, alcance, solicitud.employee_id, hoy)
      if (!saldo.ok) return saldo
      const disponible = saldo.disponible
      if (rango.dias > disponible) {
        return {
          ok: false,
          error: `No se puede aprobar: son ${rango.dias} días hábiles y el saldo disponible ahora ` +
            `es ${disponible}. Pudo haberse aprobado otra solicitud en el medio.`,
        }
      }
    }

    // 1. Las ausencias primero. Upsert con ignoreDuplicates para que un reintento no falle:
    // el unique de la tabla es lo que hace idempotente esta operación. Llevan la empresa de la
    // SOLICITUD (hoy igual a la activa, y `upsertarEnEmpresa` lo comprueba contra el ámbito).
    const errorAusencias = await db.upsertarEnEmpresa(
      'rrhh_ausencias',
      solicitud.empresa_id,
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
      AUSENCIA_CONFLICTO,
    )
    if (errorAusencias) {
      return { ok: false, error: `No se pudieron registrar las ausencias: ${errorAusencias}` }
    }
  }

  if (siguiente === 'rechazada' || (siguiente === 'cancelada' && solicitud.estado === 'aprobada')) {
    // Cancelar una aprobada obliga a revertir sus ausencias: si quedaran, el saldo seguiría
    // descontando días que la persona no tomó. Rechazar también las borra, aunque la solicitud siga
    // pendiente: si una aprobación anterior escribió las ausencias y falló al cambiar el estado, la
    // rechazada quedaría descontando saldo para siempre. Sin ausencias, borrar no hace nada.
    const error = await db.borrarDonde('rrhh_ausencias', { solicitud_id: solicitud.id })
    if (error) {
      return { ok: false, error: `No se pudieron revertir las ausencias: ${error}` }
    }
  }

  // 2. El estado, al final. `escribir` cuenta las filas: si el filtro de ámbito no encontró la
  // solicitud, PostgREST contestaría `error: null` y esto diría «listo» sin haber cambiado nada.
  //
  // Y solo si SIGUE en el estado que se leyó: dos resoluciones a la vez (aprobar y cancelar, o aprobar
  // dos veces) leían el mismo estado y la segunda pisaba a la primera, duplicando avisos y dejando
  // ausencias huérfanas. Es lo que ya hacía la vía guiada con `escribirSiSigue`.
  const error = await db.escribir('rrhh_solicitudes', solicitud.id, {
    estado: siguiente,
    aprobador_email: siguiente === 'pendiente' ? '' : email,
    resolucion: resolucion.trim(),
    resuelto_el: siguiente === 'pendiente' ? null : new Date().toISOString(),
  }, 'Esa solicitud', { estado: solicitud.estado })

  if (error === mensajeSinFilas('Esa solicitud')) {
    // Alguien la resolvió entre que se leyó y se escribió. Las ausencias que esta llamada pudo haber
    // escrito se revierten salvo que la ganadora la dejara aprobada (son las mismas filas).
    if (siguiente === 'aprobada') {
      const ahora = await getSolicitud(ambito, alcance, solicitud.id)
      if (ahora && ahora.estado !== 'aprobada') await db.borrarDonde('rrhh_ausencias', { solicitud_id: solicitud.id })
    }
    return { ok: false, error: `${mensajeSinFilas('Esa solicitud')}, o otra persona la resolvió antes que tú. Recarga para ver cómo quedó.` }
  }
  if (error) {
    return {
      ok: false,
      error: `Las ausencias se registraron pero no se pudo cambiar el estado de la solicitud ` +
        `(${error}). Volvé a intentar la aprobación: no se van a duplicar.`,
    }
  }

  // Cancelar no avisa. Ni la nota de resolución ni el motivo viajan: solo el resultado.
  if (siguiente === 'aprobada' || siguiente === 'rechazada') {
    after(() => notificar({
      aviso: {
        tipo: 'solicitud_resuelta',
        tipoAusencia: solicitud.tipo,
        desde: solicitud.desde,
        hasta: solicitud.hasta,
        resultado: siguiente,
      },
      referenciaId: solicitud.id,
      sujetoEmployeeId: solicitud.employee_id,
      actorEmail: email,
      ambito,
      solicitanteEmail: solicitud.solicitante_email,
    }))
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
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para registrar ausencias' }
  if (!alcanzaA(alcance, datos.employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }
  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const db = clienteConAmbito(ambito)
  const colaborador = await empresaDelColaborador(db, datos.employeeId)
  if (!colaborador.ok) return colaborador

  const rango = await diasDelRango(datos.desde, datos.hasta)
  if (!rango.ok) return rango

  const error = await db.upsertarEnEmpresa(
    'rrhh_ausencias',
    colaborador.empresaId,
    rango.fechas.map(fecha => ({
      employee_id: datos.employeeId,
      fecha,
      tipo: datos.tipo,
      origen: 'directa',
      registrado_por_email: email,
      notas: datos.notas?.trim() ?? '',
    })),
    AUSENCIA_CONFLICTO,
  )
  if (error) return { ok: false, error: `No se pudieron registrar las ausencias: ${error}` }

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
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para cargar saldos' }
  if (!alcanzaA(alcance, employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const hoy = fechaEnHonduras()

  const db = clienteConAmbito(ambito)
  const { data: emp, error: errorEmp } = await db.tabla('employees', 'start_date,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()
  if (errorEmp) return { ok: false, error: errorEmp.message }
  if (!emp) return { ok: false, error: 'Ese colaborador no existe o está fuera de tu ámbito' }

  const inicio = (emp as { start_date: string | null }).start_date ?? null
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

  // ── Leer, corregir los que existen, insertar los que faltan: NO un upsert ──
  // Esta carga se puede volver a correr para corregir, o sea que tiene que sobrescribir períodos
  // existentes, y un upsert con `DO UPDATE` no tiene WHERE de ámbito: la clave (employee_id,
  // numero) no incluye `empresa_id`, así que una fila de otra empresa con la misma clave se
  // reescribiría. Por eso los existentes se leen por el ámbito y se corrigen con `escribir` (que
  // acota por id y empresa y cuenta filas), y solo los que faltan se insertan. Un período que
  // choque con una fila de otra empresa, invisible para esta lectura, hace fallar el insert por la
  // clave única: se ve, no se pisa.
  const empresaId = (emp as { empresa_id: string | null }).empresa_id
  const { data: existentes, error: errorLeer } = await db
    .tabla('rrhh_periodos_vacaciones', 'id,numero')
    .eq('employee_id', employeeId)
  if (errorLeer) return { ok: false, error: `No se pudieron leer los períodos: ${errorLeer.message}` }
  const idPorNumero = new Map((existentes ?? []).map((f: { id: string; numero: number }) => [f.numero, f.id]))

  for (const [i, p] of periodos.entries()) {
    const datos = {
      desde: p.desde,
      hasta: p.hasta,
      dias_derecho: p.dias_derecho,
      // El ajuste va entero en el ÚLTIMO período: es el más reciente y el que sigue vivo, así que
      // es donde el saldo lo va a poder usar. Repartirlo entre todos escondería su origen.
      dias_iniciales: i === periodos.length - 1 ? ajuste : 0,
    }
    const id = idPorNumero.get(p.numero)
    const error = id
      ? await db.escribir('rrhh_periodos_vacaciones', id, datos, `El período ${p.numero}`)
      : (await db.insertarEnEmpresa('rrhh_periodos_vacaciones', empresaId, {
          employee_id: employeeId,
          numero: p.numero,
          ...datos,
        })).error
    if (error) {
      return {
        ok: false,
        error: `No se pudieron cargar los períodos (falló el ${p.numero}): ${error}. ` +
          `Volvé a correr la carga: es idempotente.`,
      }
    }
  }

  revalidar()
  return { ok: true, periodos: periodos.length }
}

/**
 * Modifica una solicitud: sus fechas, su tipo o su motivo.
 *
 * ── Las dos modificaciones son distintas ──
 * Mientras está PENDIENTE, la persona cambia de opinión: no hay días materializados, no hay saldo
 * comprometido, y no le debe explicación a nadie. Es un update y nada más.
 *
 * Una vez APROBADA, sus días ya están en `rrhh_ausencias` y su saldo ya se descontó. Modificarla
 * es revertir los días viejos y poner otros, y sólo lo hace RRHH con un motivo escrito — sin ese
 * rastro, un rango cambiado se ve exactamente igual que uno bien capturado desde el principio.
 * Quién puede qué lo decide `puedeEditarSolicitud`, que es puro y tiene tests.
 *
 * ── El saldo se valida ANTES de borrar nada ──
 * La tentación es borrar los días viejos, mirar el saldo y poner los nuevos. Si el saldo no
 * alcanza, esa secuencia deja una solicitud aprobada SIN días: el saldo se infla y la planilla
 * deja de ver una ausencia que sí ocurrió. Acá el disponible se corrige en memoria —se le suman
 * los días que esta misma solicitud tiene tomados hoy, porque van a devolverse— y recién con la
 * cuenta hecha se escribe. Si no alcanza, no se tocó nada.
 *
 * ── Y el orden de las dos escrituras es el mismo que al aprobar ──
 * Ausencias primero, estado después, por el mismo motivo: si se corta en medio, quedan las
 * ausencias nuevas con la fila sin actualizar —visible y auto-curable al reintentar— en vez de
 * unas fechas nuevas cuyos días siguen siendo los viejos, que es la respuesta equivocada en
 * silencio.
 */
export async function editarSolicitud(
  solicitudId: string,
  datos: {
    tipo: TipoSolicitable
    desde: string
    hasta: string
    motivo: string
    /** Obligatorio si la solicitud ya está aprobada. Queda en el registro. */
    justificacion?: string
    /** Motivo para saltarse la anticipación mínima. Sólo lo puede usar quien aprueba. */
    excepcionAnticipacion?: string
  },
): Promise<Resultado<{ dias: number }>> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const solicitud = await getSolicitud(ambito, alcance, solicitudId)
  if (!solicitud) return { ok: false, error: 'La solicitud no existe o está fuera de tu alcance' }
  if (solicitud.flujo !== 1) return { ok: false, error: POR_ETAPAS }

  // "Propia" es de quien la pidió, y se compara por el correo del solicitante — no por el alcance.
  // Con alcance 'todos' cualquier fila "le alcanza" a quien administra, y eso no la vuelve suya.
  const permiso = puedeEditarSolicitud(solicitud.estado, {
    esPropia: solicitud.solicitante_email === email,
    canEdit: perms.canEdit,
  })
  if (!permiso.ok) return { ok: false, error: permiso.explicacion }

  const justificacion = (datos.justificacion ?? '').trim()
  if (permiso.requiereJustificacion && !justificacion) {
    return {
      ok: false,
      error: 'Escribí por qué se modifica: esta solicitud ya está aprobada y sus días están en la ' +
        'planilla, así que el cambio queda registrado con tu nombre.',
    }
  }

  if (datos.hasta < datos.desde) {
    return { ok: false, error: 'La fecha de fin no puede ser anterior a la de inicio' }
  }

  const rango = await diasDelRango(datos.desde, datos.hasta)
  if (!rango.ok) return rango

  // También al editar: sin esto bastaría pedir para dentro de un mes y después mover la fecha a
  // mañana. La excepción ya escrita NO se arrastra sola — si el cambio vuelve a incumplir el
  // mínimo, hay que volver a autorizarlo, porque autoriza una fecha concreta y no la solicitud.
  const anticipacion = await revisarAnticipacion(datos, perms.canApprove)
  if (!anticipacion.ok) return { ok: false, error: anticipacion.error }

  const db = clienteConAmbito(ambito)
  const eraAprobada = solicitud.estado === 'aprobada'

  if (CONSUME_SALDO.has(datos.tipo)) {
    const hoy = fechaEnHonduras()
    const saldo = await disponibleParaValidar(ambito, alcance, solicitud.employee_id, hoy)
    if (!saldo.ok) return saldo
    const disponible = saldo.disponible

    // Los días que esta solicitud tiene tomados HOY vuelven al saldo si se modifica, así que
    // cuentan como disponibles para ella misma. Sin esto, mover una semana un día para adelante
    // se rechazaría por "saldo insuficiente" comparando contra un disponible que ya la descontó.
    const propios = eraAprobada && CONSUME_SALDO.has(solicitud.tipo) ? solicitud.dias_habiles : 0
    const efectivo = disponible + propios

    if (rango.dias > efectivo) {
      return {
        ok: false,
        error: `La solicitud quedaría en ${rango.dias} días hábiles y el saldo disponible ` +
          `${propios > 0 ? `—contando los ${propios} que esta misma libera— ` : ''}es ${efectivo}.`,
      }
    }
  }

  if (eraAprobada) {
    // Se revierten los días viejos y se ponen los nuevos. Borrar por `solicitud_id` toca sólo los
    // de esta solicitud: los de otra, o los que RRHH registró directo, no llevan este id.
    const errorBorrado = await db.borrarDonde('rrhh_ausencias', { solicitud_id: solicitud.id })
    if (errorBorrado) {
      return { ok: false, error: `No se pudieron revertir los días viejos: ${errorBorrado}` }
    }

    // Las ausencias nuevas llevan la empresa de la solicitud, como al aprobar.
    const errorAusencias = await db.upsertarEnEmpresa(
      'rrhh_ausencias',
      solicitud.empresa_id,
      rango.fechas.map(fecha => ({
        employee_id: solicitud.employee_id,
        fecha,
        tipo: datos.tipo,
        origen: 'solicitud',
        solicitud_id: solicitud.id,
        periodo_id: null,
        registrado_por_email: email,
      })),
      AUSENCIA_CONFLICTO,
    )
    if (errorAusencias) {
      return {
        ok: false,
        error: `Los días viejos se revirtieron pero los nuevos no se pudieron registrar ` +
          `(${errorAusencias}). La solicitud quedó aprobada sin días: volvé a guardarla.`,
      }
    }
  }

  const error = await db.escribir('rrhh_solicitudes', solicitud.id, {
    tipo: datos.tipo,
    desde: datos.desde,
    hasta: datos.hasta,
    dias_habiles: rango.dias,
    motivo: datos.motivo.trim(),
    // Se reescribe siempre, también con cadena vacía: si el cambio movió las fechas a un rango
    // que SÍ cumple la política, la excepción vieja tiene que desaparecer. Dejarla pegada
    // marcaría como excepcional una solicitud que dejó de serlo.
    excepcion_anticipacion: anticipacion.excepcion,
    // Los tres campos del rastro van juntos o ninguno: el CHECK de la base lo exige, y una
    // modificación con autor pero sin motivo sería un dato a medias que nadie puede interpretar.
    ...(justificacion
      ? {
          modificado_por_email: email,
          modificado_en: new Date().toISOString(),
          motivo_modificacion: justificacion,
        }
      : {}),
  }, 'Esa solicitud')

  if (error) {
    return {
      ok: false,
      error: eraAprobada
        ? `Los días se actualizaron pero la solicitud no (${error}). Volvé a guardarla: ` +
          `no se van a duplicar.`
        : `No se pudo modificar la solicitud: ${error}`,
    }
  }

  revalidar()
  return { ok: true, dias: rango.dias }
}
