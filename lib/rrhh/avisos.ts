// A quién hay que avisarle que se le vencen las vacaciones, y qué dice ese correo.
//
// Módulo PURO: sin Supabase, sin Resend, sin `new Date()`. El "hoy" entra por parámetro, igual que
// en todo el resto del módulo, para que la decisión de a quién se avisa sea comprobable sin red.
// El envío vive en lib/rrhh/avisos-server.ts.
//
// ── Por qué existe ──
// El sistema ya CALCULA qué días se vencen y cuándo, y lo muestra en el tablero y en Mis
// vacaciones. Pero mostrarlo a quien ya entró no sirve para lo que se pidió en la reunión: que el
// sistema "presione" para que la gente tome sus días antes de perderlos. Quien está por perder
// días es justamente quien no entra al portal.
//
// ── La cadencia es una decisión OPERATIVA, y se dice ──
// Los umbrales de abajo no son un dato legal. El artículo 346 y el límite de acumulación sí lo
// son, y de ahí sale la FECHA de vencimiento; cuántas veces se avisa antes es una elección de
// MPL sobre cómo quiere molestar a su gente. Está acá, con nombre, para que cambiarla sea una
// línea y una conversación, no una arqueología.
//
// Es una distinción deliberada con los parámetros de incapacidad, que el sistema se niega a
// inventar: aquellos son un hecho legal que alguien tiene que confirmar; éste es una preferencia
// que cualquiera puede fijar sin consultar a nadie.

import { diferenciaEnDias } from './tablero'
import type { Carril, EstadoProceso } from './procesos'

/** Días antes del vencimiento en los que se manda un aviso. De más lejano a más cercano. */
export const UMBRALES_AVISO = [60, 30, 15] as const

export type Umbral = (typeof UMBRALES_AVISO)[number]

/** Qué tan cerca está el vencimiento. Cambia el tono del correo, no su contenido. */
export type Urgencia = 'lejano' | 'proximo' | 'inminente'

export function urgenciaDe(umbral: Umbral): Urgencia {
  if (umbral >= 60) return 'lejano'
  if (umbral >= 30) return 'proximo'
  return 'inminente'
}

/** Lo mínimo que hace falta de una persona para decidir si se le avisa. */
export interface PersonaConVencimiento {
  employeeId: string
  nombre: string
  /** Puede venir vacío: hay gente del padrón sin correo cargado. */
  email: string
  /** Lo que devuelve `proximoVencimiento`. `null` si no hay nada que perder. */
  vencimiento: { numero: number; dias: number; fecha: string } | null
}

export interface Aviso {
  employeeId: string
  nombre: string
  email: string
  /** Número del período que vence. */
  periodo: number
  /** Días que se pierden si no los toma. */
  dias: number
  /** Fecha en que se pierden. */
  fecha: string
  /** Días de calendario que faltan. */
  restantes: number
  umbral: Umbral
  urgencia: Urgencia
  /** Identidad del aviso, para no mandarlo dos veces. Ver `clave`. */
  clave: string
}

/**
 * La razón por la que alguien QUEDÓ FUERA del envío.
 *
 * Se reporta en vez de descartarse en silencio: "no se le avisó a nadie" y "no había a quién
 * avisarle" se ven igual en un log vacío, y sólo uno de los dos es un problema. El caso
 * `sin_correo` es el que RRHH tiene que arreglar en el padrón.
 */
export type MotivoOmision = 'sin_vencimiento' | 'sin_correo' | 'ya_avisado' | 'fuera_de_umbral'

export interface Omitido {
  employeeId: string
  nombre: string
  motivo: MotivoOmision
}

/**
 * La identidad de un aviso: una persona, un período, un umbral.
 *
 * Con esta clave, alguien que cruza el umbral de 60 recibe un correo y no vuelve a recibir el
 * mismo hasta cruzar el de 30. Sin ella, el envío diario mandaría el mismo aviso todos los días
 * hasta que la persona tome sus días — que es la forma más rápida de que todo el mundo aprenda a
 * ignorar los correos del portal.
 */
export function clave(employeeId: string, periodo: number, umbral: Umbral): string {
  return `vencimiento:${employeeId}:${periodo}:${umbral}`
}

/**
 * El umbral que le corresponde a un vencimiento que está a `restantes` días.
 *
 * Es el MÁS CERCANO de los que ya se cruzaron: a 40 días corresponde el de 60, porque el de 30
 * todavía no se alcanzó. Devuelve null cuando falta más que el umbral más lejano —todavía no hay
 * nada que decir— y también cuando la fecha ya pasó.
 *
 * ── Por qué no se avisa después del vencimiento ──
 * Los días ya se perdieron. Un correo diciéndoselo a la persona no le devuelve nada y sólo sirve
 * para que asocie los avisos del portal con malas noticias inevitables. Eso es información para
 * RRHH, y va por otro camino: la pantalla de saldos, donde los días vencidos ya se muestran.
 */
export function umbralPara(restantes: number): Umbral | null {
  if (restantes < 0) return null
  const cruzados = UMBRALES_AVISO.filter(u => restantes <= u)
  if (cruzados.length === 0) return null
  return cruzados[cruzados.length - 1]!
}

/**
 * Reparte al padrón entre quienes reciben aviso y quienes no, con el motivo.
 *
 * `yaAvisados` son las claves que ya se mandaron alguna vez. Quien llama las trae de la base; acá
 * son un conjunto de texto, que es lo que hace esta función comprobable sin base.
 */
export function repartirAvisos(
  padron: readonly PersonaConVencimiento[],
  hoy: string,
  yaAvisados: ReadonlySet<string>,
): { avisos: Aviso[]; omitidos: Omitido[] } {
  const avisos: Aviso[] = []
  const omitidos: Omitido[] = []

  for (const p of padron) {
    const omitir = (motivo: MotivoOmision) =>
      omitidos.push({ employeeId: p.employeeId, nombre: p.nombre, motivo })

    if (!p.vencimiento) { omitir('sin_vencimiento'); continue }

    const restantes = diferenciaEnDias(hoy, p.vencimiento.fecha)
    const umbral = umbralPara(restantes)
    if (umbral === null) { omitir('fuera_de_umbral'); continue }

    const k = clave(p.employeeId, p.vencimiento.numero, umbral)
    if (yaAvisados.has(k)) { omitir('ya_avisado'); continue }

    // El correo se comprueba DESPUÉS del umbral a propósito: así "sin correo" sólo aparece para
    // quien de verdad necesitaba el aviso, y no para las 44 personas del padrón todos los días.
    if (!p.email.trim()) { omitir('sin_correo'); continue }

    avisos.push({
      employeeId: p.employeeId,
      nombre: p.nombre,
      email: p.email.trim(),
      periodo: p.vencimiento.numero,
      dias: p.vencimiento.dias,
      fecha: p.vencimiento.fecha,
      restantes,
      umbral,
      urgencia: urgenciaDe(umbral),
      clave: k,
    })
  }

  return { avisos, omitidos }
}

// ── El contenido del correo ─────────────────────────────────────────────────────
//
// Puro, como `lib/portal-admin/bienvenida.ts` y por el mismo motivo: el texto de un correo se
// tiene que poder revisar sin mandar nada.

export interface CorreoAviso {
  asunto: string
  html: string
  texto: string
}

const ENCABEZADO: Record<Urgencia, string> = {
  lejano: 'Tenés vacaciones por vencer',
  proximo: 'Tus vacaciones vencen este mes',
  inminente: 'Últimos días para tomar tus vacaciones',
}

/**
 * El correo de un aviso.
 *
 * ── Qué NO dice ──
 * No dice cuándo tomarlas ni pide una respuesta. Aprobar unas vacaciones depende de quién cubre a
 * quién, y eso no está en la base — decidirlo desde un correo automático sería el sistema
 * opinando sobre algo que no sabe. Dice el hecho (cuántos días, hasta cuándo) y a dónde ir.
 *
 * `urlPortal` puede ser null cuando no hay dominio configurado: entonces el correo sale sin enlace
 * en vez de con uno roto.
 */
export function correoDeAviso(aviso: Aviso, urlPortal: string | null): CorreoAviso {
  const dias = `${aviso.dias} ${aviso.dias === 1 ? 'día' : 'días'}`
  const enlace = urlPortal ? `${urlPortal}/portales/rrhh/mis-vacaciones` : null

  const asunto = `${ENCABEZADO[aviso.urgencia]}: ${dias} hasta el ${aviso.fecha}`

  const lineas = [
    `Hola ${aviso.nombre},`,
    '',
    `Tenés ${dias} de vacaciones del período ${aviso.periodo} que se vencen el ` +
      `${aviso.fecha}. Después de esa fecha se pierden.`,
    '',
    enlace
      ? `Podés pedirlas desde el portal: ${enlace}`
      : 'Podés pedirlas desde el portal, en Recursos Humanos → Vacaciones y Permisos.',
    '',
    'Si ya las tenés planificadas o no te corresponde tomarlas ahora, hablalo con tu jefatura ' +
      'o con Recursos Humanos.',
  ]

  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1e1e1e">',
    `<p>Hola ${escapar(aviso.nombre)},</p>`,
    `<p>Tenés <strong>${dias}</strong> de vacaciones del período ${aviso.periodo} que se vencen ` +
      `el <strong>${aviso.fecha}</strong>. Después de esa fecha se pierden.</p>`,
    enlace
      ? `<p><a href="${enlace}" style="color:#11327b">Pedirlas desde el portal</a></p>`
      : '<p>Podés pedirlas desde el portal, en Recursos Humanos → Vacaciones y Permisos.</p>',
    '<p style="color:#606060;font-size:14px">Si ya las tenés planificadas o no te corresponde ' +
      'tomarlas ahora, hablalo con tu jefatura o con Recursos Humanos.</p>',
    '</div>',
  ].join('')

  return { asunto, html, texto: lineas.join('\n') }
}

/**
 * El correo que recibe RRHH cuando se abre un onboarding: qué le pidió el sistema a IT.
 *
 * Es lo que se acordó en la reunión — que Recursos Humanos reciba copia de la creación de correos
 * y accesos— y va por acá y no por `lib/it-manager/notificaciones.ts` porque el destinatario es
 * RRHH, no IT: son dos audiencias con dos motivos distintos para leerlo.
 */
export function correoDeOnboarding(
  datos: { colaborador: string; fechaObjetivo: string | null; tareas: readonly string[] },
  urlPortal: string | null,
): CorreoAviso {
  const cuantas = datos.tareas.length
  const asunto = `Onboarding de ${datos.colaborador}: ${cuantas} ` +
    `${cuantas === 1 ? 'gestión abierta con IT' : 'gestiones abiertas con IT'}`

  const cuando = datos.fechaObjetivo
    ? `Fecha de ingreso: ${datos.fechaObjetivo}.`
    : 'Sin fecha de ingreso registrada.'
  const enlace = urlPortal ? `${urlPortal}/portales/rrhh/procesos` : null

  const lineas = [
    `Se abrió el proceso de alta de ${datos.colaborador}. ${cuando}`,
    '',
    'IT tiene estas gestiones pendientes:',
    ...datos.tareas.map(t => `  · ${t}`),
    '',
    enlace ? `Seguimiento: ${enlace}` : 'Seguimiento en Recursos Humanos → Altas y bajas.',
  ]

  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1e1e1e">',
    `<p>Se abrió el proceso de alta de <strong>${escapar(datos.colaborador)}</strong>. ${escapar(cuando)}</p>`,
    '<p>IT tiene estas gestiones pendientes:</p>',
    `<ul>${datos.tareas.map(t => `<li>${escapar(t)}</li>`).join('')}</ul>`,
    enlace
      ? `<p><a href="${enlace}" style="color:#11327b">Ver el proceso</a></p>`
      : '<p>Seguimiento en Recursos Humanos → Altas y bajas.</p>',
    '</div>',
  ].join('')

  return { asunto, html, texto: lineas.join('\n') }
}

// ── Evaluaciones de desempeño ───────────────────────────────────────────────────
//
// Dos momentos, dos correos: cuando el evaluador la manda, y cuando lleva días sin firmarse.
//
// ── Ninguno de los dos lleva la calificación ──
// Ni la nota global, ni las competencias, ni el comentario del evaluador. Un correo pasa por
// servidores que no son de MPL, se reenvía sin querer y se lee en la pantalla del teléfono en una
// sala llena de gente. Lo que la persona necesita saber por correo es que TIENE algo que revisar;
// el contenido está detrás de su sesión, que es donde puede leerlo tranquila.
//
// Es la misma línea que el módulo ya trazó con el diagnóstico de una incapacidad: el hecho circula,
// el detalle no.

/**
 * Días que una evaluación puede quedarse sin firmar antes de que se mande un recordatorio.
 *
 * Como los umbrales de vencimiento, es una decisión OPERATIVA de MPL y no un dato legal. Una sola
 * vez y no una escalera: insistirle a alguien tres veces para que firme su evaluación deja de ser
 * un recordatorio y pasa a ser presión, que es lo contrario de lo que una evaluación necesita.
 */
export const DIAS_RECORDATORIO_FIRMA = 7

/** Lo mínimo que hace falta de una evaluación para avisar sobre ella. */
export interface EvaluacionParaAvisar {
  id: string
  employeeId: string
  colaborador: string
  email: string
  periodo: string
  /** Cuándo se envió. Null si todavía es borrador. */
  enviadaEl: string | null
}

/** La identidad del recordatorio de firma: una evaluación, un recordatorio. */
export function claveFirma(evaluacionId: string): string {
  return `firma_evaluacion:${evaluacionId}`
}

export interface RecordatorioFirma {
  evaluacion: EvaluacionParaAvisar
  /** Días que lleva sin firmar. */
  dias: number
  clave: string
}

/**
 * Cuáles de las evaluaciones enviadas merecen un recordatorio hoy.
 *
 * Recibe SÓLO las que están en estado 'enviada' — quien llama ya filtró por estado, porque eso lo
 * sabe la consulta y no esta función. Acá se decide por el tiempo transcurrido y por si ya se
 * avisó.
 */
export function evaluacionesPorRecordar(
  enviadas: readonly EvaluacionParaAvisar[],
  hoy: string,
  yaAvisados: ReadonlySet<string>,
): { recordatorios: RecordatorioFirma[]; omitidos: Omitido[] } {
  const recordatorios: RecordatorioFirma[] = []
  const omitidos: Omitido[] = []

  for (const e of enviadas) {
    const omitir = (motivo: MotivoOmision) =>
      omitidos.push({ employeeId: e.employeeId, nombre: e.colaborador, motivo })

    // Sin fecha de envío no se puede contar el tiempo. Es un dato incoherente con el estado
    // 'enviada', así que se reporta en vez de asumir una fecha.
    if (!e.enviadaEl) { omitir('sin_vencimiento'); continue }

    const dias = diferenciaEnDias(e.enviadaEl.slice(0, 10), hoy)
    if (dias < DIAS_RECORDATORIO_FIRMA) { omitir('fuera_de_umbral'); continue }

    const k = claveFirma(e.id)
    if (yaAvisados.has(k)) { omitir('ya_avisado'); continue }
    if (!e.email.trim()) { omitir('sin_correo'); continue }

    recordatorios.push({ evaluacion: { ...e, email: e.email.trim() }, dias, clave: k })
  }

  return { recordatorios, omitidos }
}

/**
 * El correo que anuncia una evaluación recién enviada.
 *
 * No dice quién evaluó ni qué salió: dice que hay algo que revisar y firmar, y a dónde ir. Firmar
 * es la trazabilidad de que la persona la vio, así que el correo tiene que llevarla a mirarla, no
 * ahorrarle el viaje.
 */
export function correoDeEvaluacion(
  evaluacion: Pick<EvaluacionParaAvisar, 'colaborador' | 'periodo'>,
  urlPortal: string | null,
): CorreoAviso {
  const enlace = urlPortal ? `${urlPortal}/portales/rrhh/desempeno` : null

  const lineas = [
    `Hola ${evaluacion.colaborador},`,
    '',
    `Tenés tu evaluación de desempeño del período ${evaluacion.periodo} lista para revisar.`,
    '',
    enlace
      ? `Abrila y firmala acá: ${enlace}`
      : 'Abrila desde el portal, en Recursos Humanos → Desempeño.',
    '',
    'Al firmarla podés dejar tu propio comentario. Firmar deja constancia de que la viste, no de ' +
      'que estés de acuerdo.',
  ]

  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1e1e1e">',
    `<p>Hola ${escapar(evaluacion.colaborador)},</p>`,
    `<p>Tenés tu evaluación de desempeño del período <strong>${escapar(evaluacion.periodo)}</strong> ` +
      'lista para revisar.</p>',
    enlace
      ? `<p><a href="${enlace}" style="color:#11327b">Revisarla y firmarla</a></p>`
      : '<p>Abrila desde el portal, en Recursos Humanos → Desempeño.</p>',
    '<p style="color:#606060;font-size:14px">Al firmarla podés dejar tu propio comentario. Firmar ' +
      'deja constancia de que la viste, no de que estés de acuerdo.</p>',
    '</div>',
  ].join('')

  return {
    asunto: `Tu evaluación de desempeño de ${evaluacion.periodo} está lista`,
    html,
    texto: lineas.join('\n'),
  }
}

/** El recordatorio de una evaluación que lleva días sin firmar. */
export function correoDeFirmaPendiente(
  recordatorio: RecordatorioFirma,
  urlPortal: string | null,
): CorreoAviso {
  const { evaluacion, dias } = recordatorio
  const enlace = urlPortal ? `${urlPortal}/portales/rrhh/desempeno` : null

  const lineas = [
    `Hola ${evaluacion.colaborador},`,
    '',
    `Tu evaluación de desempeño del período ${evaluacion.periodo} sigue sin firmar desde hace ` +
      `${dias} días.`,
    '',
    enlace
      ? `Podés revisarla acá: ${enlace}`
      : 'Podés revisarla desde el portal, en Recursos Humanos → Desempeño.',
    '',
    'Si no estás de acuerdo con algo, firmala igual y dejalo escrito en tu comentario: eso queda ' +
      'en tu expediente.',
  ]

  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1e1e1e">',
    `<p>Hola ${escapar(evaluacion.colaborador)},</p>`,
    `<p>Tu evaluación de desempeño del período <strong>${escapar(evaluacion.periodo)}</strong> sigue ` +
      `sin firmar desde hace <strong>${dias} días</strong>.</p>`,
    enlace
      ? `<p><a href="${enlace}" style="color:#11327b">Revisarla</a></p>`
      : '<p>Podés revisarla desde el portal, en Recursos Humanos → Desempeño.</p>',
    '<p style="color:#606060;font-size:14px">Si no estás de acuerdo con algo, firmala igual y ' +
      'dejalo escrito en tu comentario: eso queda en tu expediente.</p>',
    '</div>',
  ].join('')

  return {
    asunto: `Te falta firmar tu evaluación de ${evaluacion.periodo}`,
    html,
    texto: lineas.join('\n'),
  }
}

// ── Avisos de plazo de un proceso de ingreso ────────────────────────────────────
//
// Dos momentos, y siempre al CARRIL entero (todas las personas con ese rol en la empresa del
// proceso), no a una persona: la tarea pendiente es de «IT» o de «Recursos Humanos», no de quien
// hoy tenga el turno.
//
//   · `proceso_ingreso_pendiente`     — faltan de 1 a 3 días y el carril tiene tareas obligatorias
//                                        sin hacer. Solo al carril al que le faltan.
//   · `proceso_ingresa_hoy_sin_listo` — la persona ingresa hoy y al carril aún le faltan tareas.
//   · `proceso_fecha_cambiada`        — a IT, cuando se inicia un onboarding o se mueve su fecha.
//
// Un proceso vencido (fecha pasada) no genera aviso nuevo: ya se ve en la pantalla de altas, y
// repetirlo cada día es el camino a que se ignoren los correos. Los umbrales son una decisión
// OPERATIVA (como los de vacaciones), no un dato legal.

/** Días antes del ingreso desde los que se avisa (1 a este número, ambos incluidos). */
export const DIAS_AVISO_PROCESO = 3

export type TipoAvisoProceso =
  | 'proceso_ingreso_pendiente'
  | 'proceso_ingresa_hoy_sin_listo'
  | 'proceso_fecha_cambiada'

export interface AvisoDeProceso {
  tipo: TipoAvisoProceso
  carril: Carril
}

const CARRILES: readonly Carril[] = ['rrhh', 'it']

/**
 * Qué avisos de plazo le tocan hoy a un proceso. Puro: `diasRestantes` ya viene calculado
 * (positivo = faltan días, 0 = hoy, negativo = ya pasó; ver `diasHastaObjetivo`).
 */
export function avisosDeProceso(proceso: {
  diasRestantes: number | null
  faltan: { rrhh: number; it: number }
  estadoReal: EstadoProceso
}): AvisoDeProceso[] {
  if (proceso.estadoReal !== 'abierto' && proceso.estadoReal !== 'bloqueado') return []
  const dias = proceso.diasRestantes
  if (dias === null || dias < 0 || dias > DIAS_AVISO_PROCESO) return []

  const tipo: TipoAvisoProceso = dias === 0 ? 'proceso_ingresa_hoy_sin_listo' : 'proceso_ingreso_pendiente'
  return CARRILES.filter(c => proceso.faltan[c] > 0).map(carril => ({ tipo, carril }))
}

/** La identidad de un aviso de plazo: un proceso, un tipo, un carril, un día. */
export function claveAvisoProceso(
  procesoId: string, tipo: TipoAvisoProceso, carril: Carril, hoy: string,
): string {
  return `proceso:${procesoId}:${tipo}:${carril}:${hoy}`
}

/** Una persona con acceso a algún portal, tal como la lee el servidor. */
export interface UsuarioConAcceso {
  email: string
  activo: boolean
  superAdmin: boolean
  /** Rol en el portal del carril; null si no tiene fila de acceso. */
  rol: string | null
  /** Empresas en las que puede operar (`user_empresa_access`). */
  empresas: readonly string[]
}

/** Los roles de cada portal que cuentan como «el carril». */
export const ROLES_DE_CARRIL: Record<Carril, readonly string[]> = {
  rrhh: ['admin_rrhh', 'analista_rrhh'],
  it: ['admin', 'tecnico'],
}

/**
 * Los correos de un carril para una empresa: activos, con correo, con el rol del carril y con
 * acceso a la empresa del proceso (el super admin entra a todas, como en el guard). Normalizados,
 * sin repetidos y ordenados.
 */
export function destinatariosDeCarril(
  usuarios: readonly UsuarioConAcceso[], carril: Carril, empresaId: string,
): string[] {
  const correos = usuarios
    .filter(u => u.activo)
    .filter(u => u.superAdmin || (u.rol !== null && ROLES_DE_CARRIL[carril].includes(u.rol)))
    .filter(u => u.superAdmin || u.empresas.includes(empresaId))
    .map(u => u.email.trim().toLowerCase())
    .filter(e => e !== '')
  return [...new Set(correos)].sort()
}

const NOMBRE_CARRIL: Record<Carril, string> = { rrhh: 'Recursos Humanos', it: 'IT' }

export interface DatosAvisoProceso {
  colaborador: string
  fechaObjetivo: string | null
  diasRestantes: number | null
  /** Tareas obligatorias que le faltan al carril. */
  faltan: number
}

/**
 * El correo de un aviso de proceso. Solo nombre, fecha y cuántas tareas faltan: nada de datos
 * personales ni de lo que contiene cada tarea.
 */
export function correoDeAvisoProceso(
  aviso: AvisoDeProceso, datos: DatosAvisoProceso, urlPortal: string | null,
): CorreoAviso {
  const carril = NOMBRE_CARRIL[aviso.carril]
  const fecha = datos.fechaObjetivo ?? 'sin fecha'
  const cuantas = datos.faltan === 1 ? 'falta 1 tarea' : `faltan ${datos.faltan} tareas`
  const ruta = aviso.carril === 'it' ? '/portales/it-manager' : '/portales/rrhh/procesos'
  const enlace = urlPortal ? `${urlPortal}${ruta}` : null

  let asunto: string
  let frase: string
  switch (aviso.tipo) {
    case 'proceso_ingresa_hoy_sin_listo':
      asunto = `${datos.colaborador} ingresa hoy y aún no está todo listo`
      frase = `${datos.colaborador} ingresa hoy (${fecha}) y todavía ${cuantas} de ${carril}.`
      break
    case 'proceso_ingreso_pendiente': {
      const d = datos.diasRestantes ?? 0
      asunto = `${datos.colaborador} ingresa en ${d} ${d === 1 ? 'día' : 'días'}: ${cuantas} de ${carril}`
      frase = `${datos.colaborador} ingresa el ${fecha} y ${cuantas} de ${carril}.`
      break
    }
    case 'proceso_fecha_cambiada':
      asunto = `Cambió la fecha de ingreso de ${datos.colaborador}`
      frase = `La fecha de ingreso de ${datos.colaborador} es ahora el ${fecha}.`
      break
  }

  const texto = [
    frase, '',
    enlace ? `Revísalo aquí: ${enlace}` : `Revísalo en el portal de ${carril}.`,
  ].join('\n')

  const html = [
    '<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.6;color:#1e1e1e">',
    `<p>${escapar(frase)}</p>`,
    enlace
      ? `<p><a href="${enlace}" style="color:#11327b">Revisarlo en el portal</a></p>`
      : `<p>Revísalo en el portal de ${carril}.</p>`,
    '</div>',
  ].join('')

  return { asunto, html, texto }
}

/**
 * Escapa lo que va dentro del HTML del correo.
 *
 * Los nombres salen de `employees`, que RRHH escribe a mano: un apellido con `&` o un nombre con
 * comillas rompería el marcado, y no hace falta pensar en un ataque para que pase.
 */
export function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
