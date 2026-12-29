import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { enviarCorreo } from '@/lib/correo'
import type { MotivoFalloCorreo } from '@/lib/motivos-correo'
import { resolverUrlBase } from '@/lib/portal-admin/bienvenida'
import { ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { getEmpresas } from '@/lib/empresas/queries'
import { getSaldosDelPadron } from './saldo-server'
import { proximoVencimiento, type Saldo } from './saldo'
import { registrarFallo, type ClaseFalloAviso } from './registro-avisos'
import { leerPaginado } from './paginar'
import { alcanceTodos } from './alcance'
import { getProcesos } from './procesos-server'
import type { Carril } from './procesos'
import { EVALUACIONES_ANTERIORES_SOLO_LECTURA } from './desempeno'
import {
  avisosDeProceso, claveAvisoProceso, correoDeAvisoProceso, destinatariosDeCarril,
  correoDeAviso, correoDeEvaluacion, correoDeFirmaPendiente, correoDeOnboarding,
  evaluacionesPorRecordar, repartirAvisos,
  type Aviso, type EvaluacionParaAvisar, type Omitido, type PersonaConVencimiento,
  type TipoAvisoProceso, type UsuarioConAcceso,
} from './avisos'

/**
 * El proceso que manda los avisos de vencimiento de vacaciones.
 *
 * ── Qué NO hace ──
 * No decide a quién avisar: eso lo decide `repartirAvisos`, que es puro y tiene tests. Acá está el
 * IO —leer el padrón, reservar, enviar, confirmar— y nada más. La separación importa porque la
 * regla ("¿a quién le toca hoy?") es lo que va a cambiar cuando MPL ajuste la cadencia, y no
 * queremos tocar el envío para eso.
 *
 * ── Por qué reserva antes de enviar ──
 * Ver el bloque de la migración 20260904000000. En corto: entre "mandar dos veces" y "perder un
 * aviso", se elige perder — un correo repetido todos los días enseña a ignorar los correos.
 *
 * ── El ámbito es OBLIGATORIO en la firma, y nulo SOLO para el cron ──
 * Los dos procesos de este archivo tienen DOS caminos y no uno, y la diferencia es de seguridad:
 *
 *   - **El cron** (`app/api/rrhh/avisos-diarios/route.ts`) corre para TODO el grupo en una sola
 *     pasada. No hay sesión, así que no hay ámbito que resolver: pasa `null` y el proceso arma el
 *     suyo con las empresas ACTIVAS (`ambitoDeLaCorrida`). Desde el Incremento 3 el cron ya no es
 *     una excepción del guardián: lee y escribe las tablas de ausencias por la misma puerta que el
 *     resto (`clienteConAmbito`), con un ámbito de lista explícita, y el día que una empresa se
 *     desactive deja de avisarle sin que nadie toque el código. No hay fuga porque no hay pantalla
 *     ni respuesta que alguien lea: cada persona recibe SOLO el correo de su propio vencimiento, y
 *     el resultado vuelve al cron de Vercel y a los logs.
 *
 *   - **El botón de RRHH** (`enviarAvisosDeVencimiento` en avisos-actions.ts) es una petición de
 *     una persona, y ahí sí hay pantalla: el resultado le vuelve al navegador con los NOMBRES de
 *     los fallidos y los omitidos, y `components/rrhh/solicitudes-view.tsx` los renderiza. Con
 *     ámbito nulo, un admin de RRHH de AISA veía nombres de MPL Asesores, disparaba correos a su
 *     gente y leía en `enviados`/`evaluados` cuánta gente tiene el grupo entero. Por eso el botón
 *     pasa SU ámbito y el proceso se acota: manda y reporta únicamente lo que esa persona alcanza.
 *
 * Que el parámetro sea `Ambito | null` y no opcional es la parte que importa: obliga a que el
 * único camino «del grupo entero» sea un `null` ESCRITO en el llamador, visible en la revisión, en
 * vez de un argumento olvidado. El alcance no sirve para esto —un admin de RRHH de AISA tiene
 * `alcance.tipo === 'todos'`—: lo único que lo limita a su empresa es el ámbito.
 */

export interface ResultadoAvisos {
  /** Cuántos salieron de verdad. */
  enviados: number
  /**
   * Los que no recibieron el correo por un fallo, con su motivo: el envío falló (la reserva se liberó
   * para reintentar), no hubo empresa a quién atribuirle la reserva, o la reserva falló por un error
   * que NO es «ya estaba reservado» (en ese caso no se manda el correo, para no duplicar, y se registra).
   */
  fallidos: { nombre: string; email: string; error: string; clase: ClaseFalloAviso; motivo?: MotivoFalloCorreo }[]
  /** Por qué cada uno de los demás no recibió nada. */
  omitidos: Omitido[]
  /** Cuántas personas se evaluaron. `enviados + fallidos + omitidos` debe dar esto. */
  evaluados: number
}

/**
 * El ámbito de una corrida: el que se pasó, o —en el cron— el del grupo entero.
 *
 * El del grupo son las empresas ACTIVAS (`getEmpresas()` no trae las inactivas), como la lista de
 * `lib/rrhh/casos/avisos-casos-server.ts`: desactivar una empresa la saca del cron sin tocar nada.
 *
 * SIN empresas activas LANZA, y nadie lo atrapa: una corrida diaria que no avisa a nadie y tampoco
 * se queja es peor que una que falla, porque nadie se entera en meses. El mensaje dice que es
 * configuración, no un error del proceso.
 */
export async function ambitoDeLaCorrida(ambito: Ambito | null): Promise<Ambito> {
  if (ambito) return ambito
  const ids = (await getEmpresas()).map(e => e.id)
  if (ids.length === 0) {
    throw new Error(
      'No hay empresas activas, así que los avisos diarios no tienen a quién avisar. Es un problema de ' +
      'configuración (rrhh_empresas), no de esta corrida: activá al menos una empresa.',
    )
  }
  return ambitoVarias(ids)
}

/**
 * Corre el proceso completo.
 *
 * `hoy` entra por parámetro para poder correrlo contra una fecha dada —y para que el endpoint
 * decida la fecha del servidor una sola vez, en vez de que cada función pregunte el reloj.
 *
 * `ambito` acota a quién se le manda Y qué vuelve en el resultado. `null` es el camino del cron,
 * que corre para las empresas activas; ver el encabezado del archivo.
 *
 * Lanza si falla una lectura (el padrón, los saldos, los avisos ya enviados) o si no hay empresas
 * activas: en el cron eso es lo correcto, porque se tiene que VER.
 */
export async function correrAvisosDeVencimiento(
  hoy: string,
  ambito: Ambito | null,
): Promise<ResultadoAvisos> {
  const delaCorrida = await ambitoDeLaCorrida(ambito)
  const db = clienteConAmbito(delaCorrida)

  type Emp = { id: string; first_name: string; last_name: string; email: string | null; empresa_id: string | null }
  // El padrón va por la misma puerta, con el ámbito del botón o con el del grupo en el cron: ya no hay
  // camino sin filtro ni archivo exento. Y PAGINADO: este es el camino del cron, y una página
  // recortada deja gente sin su aviso de vencimiento sin que nada falle.
  const [emps, saldos] = await Promise.all([
    leerPaginado<Emp>(
      () => db.tabla('employees', 'id,first_name,last_name,email,empresa_id').eq('status', 'active'),
      'id',
      'No se pudo leer el padrón',
    ),
    getSaldosDelPadron(hoy, delaCorrida),
  ])

  // La empresa de cada aviso es la de la PERSONA avisada, no la del ámbito: en el cron el ámbito
  // son varias y ninguna es «la activa».
  const empresaDe = new Map(emps.map(e => [e.id, e.empresa_id]))
  const padron: PersonaConVencimiento[] = emps.map(e => ({
    employeeId: e.id,
    nombre: `${e.first_name} ${e.last_name}`.trim(),
    email: e.email ?? '',
    vencimiento: proximoVencimiento(saldos.get(e.id)?.saldo ?? VACIO),
  }))

  const yaAvisados = await getClavesEnviadas(db)
  const { avisos, omitidos } = repartirAvisos(padron, hoy, yaAvisados)

  const urlPortal = urlDelPortal()

  let enviados = 0
  const fallidos: ResultadoAvisos['fallidos'] = []

  // En serie y no en paralelo: son decenas de correos como mucho, y Resend limita la tasa. Un
  // Promise.all de 44 envíos simultáneos se gana un 429 y falla la mitad por una razón que no
  // tiene nada que ver con el aviso.
  for (const aviso of avisos) {
    const empresaId = empresaDe.get(aviso.employeeId)
    // Sin empresa no hay a quién atribuirle la reserva, y no se manda un correo sin reservar.
    if (!empresaId) {
      fallidos.push({ nombre: aviso.nombre, email: aviso.email, error: SIN_EMPRESA, clase: 'sin-empresa' })
      continue
    }
    const reserva = await reservar(db, aviso, empresaId)
    if (reserva === 'duplicada') {
      // Otra corrida ganó la carrera. No es un error: es exactamente lo que la llave primaria
      // tiene que hacer.
      omitidos.push({ employeeId: aviso.employeeId, nombre: aviso.nombre, motivo: 'ya_avisado' })
      continue
    }
    if (reserva === 'fallo') {
      // Cualquier otro error: no se sabe si el aviso salió, así que no se manda (un correo repetido es
      // peor que uno tardío), pero SE VE: queda en los fallidos del resultado y en el registro.
      fallidos.push({ nombre: aviso.nombre, email: aviso.email, error: RESERVA_FALLIDA, clase: 'reserva' })
      continue
    }

    const contenido = correoDeAviso(aviso, urlPortal)
    const envio = await enviarCorreo({
      to: aviso.email,
      subject: contenido.asunto,
      html: contenido.html,
      text: contenido.texto,
    })

    if ('error' in envio) {
      await liberar(db, aviso.clave)
      fallidos.push({
        nombre: aviso.nombre,
        email: aviso.email,
        error: envio.error,
        clase: 'envio',
        motivo: envio.motivo,
      })
      continue
    }

    await confirmar(db, aviso.clave)
    enviados++
  }

  return { enviados, fallidos, omitidos, evaluados: padron.length }
}

const SIN_EMPRESA = 'La persona no tiene empresa en el padrón, así que no se le pudo reservar el aviso'
const RESERVA_FALLIDA = 'No se pudo reservar el aviso por un error de la base, así que no se mandó el correo'

/** Saldo neutro para alguien que no aparece en el mapa. No tiene nada que vencer. */
const VACIO: Saldo = {
  detalle: [], creditos: { otorgado: 0, tomado: 0, disponible: 0 }, movimientos: [], disponible: 0, tomado: 0, vencido: 0, excedido: 0,
}

/**
 * Las claves ya reservadas.
 *
 * Incluye las que NO llegaron a enviarse. Es deliberado: una reserva sin envío la libera el propio
 * proceso, así que si sigue ahí es porque el borrado también falló — y volver a intentarla sin
 * saberlo es justo el camino al correo repetido.
 */
export async function getClavesEnviadas(db: ClienteConAmbito): Promise<Set<string>> {
  // Paginada y ordenada por `clave`, no por `id`: esta tabla NO tiene columna `id` — su llave
  // primaria es la clave misma (ver IDENTIDAD_DE_LA_TABLA en lib/empresas/tablas.ts), y pedir un
  // `order=id` haría que PostgREST respondiera con error. Una página recortada acá es leve —la
  // reserva choca igual contra la llave primaria y no sale un correo repetido— pero la lectura es
  // la misma y arreglarla cuesta lo mismo.
  const filas = await leerPaginado<{ clave: string }>(
    () => db.tabla('rrhh_avisos_enviados', 'clave'),
    'clave',
    'No se pudieron leer los avisos ya enviados',
  )
  return new Set(filas.map(f => f.clave))
}

/**
 * La URL con la que se arman los enlaces de los correos.
 *
 * Está factorizada porque la usan los cuatro correos del módulo, y porque leer el entorno en
 * cuatro lugares es cuatro lugares donde uno puede quedarse con la variable vieja.
 */
export function urlDelPortal(): string | null {
  return resolverUrlBase({
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  })
}

/** Reserva el aviso; ver `reservarClave`. */
async function reservar(db: ClienteConAmbito, aviso: Aviso, empresaId: string): Promise<Reserva> {
  return reservarClave(db, aviso.clave, aviso.employeeId, empresaId, aviso.email)
}

/** `unique_violation` de Postgres: la llave primaria (`clave`) ya existe. */
const CLAVE_DUPLICADA = '23505'

/**
 * Cómo salió la reserva:
 *  - `reservada`: la fila quedó escrita, se puede enviar;
 *  - `duplicada`: la clave ya existía —otra corrida ganó la carrera, o ya se avisó—: no se envía;
 *  - `fallo`: cualquier OTRO error. No significa «ya avisado»: no se sabe nada, así que no se envía
 *    (no duplicar) pero se registra y el llamador lo pone en el resultado.
 *
 * SOLO la violación de clave única (SQLSTATE 23505) es «ya avisado». Tratar cualquier error así
 * hacía que una causa nueva de fallo (una columna que no existe, un permiso, la base caída) se leyera
 * como «ya salió» y el cron dejara de mandar avisos sin una sola queja.
 */
export type Reserva = 'reservada' | 'duplicada' | 'fallo'

/**
 * `insertarEnEmpresa` y NO `insertar`: en el cron el ámbito son varias empresas, y `insertar` lanza
 * en el consolidado porque no hay una activa a la que atribuir la fila. La empresa es la de la
 * persona avisada, que se leyó con este mismo ámbito (el cliente lo vuelve a comprobar).
 */
export async function reservarClave(
  db: ClienteConAmbito,
  clave: string,
  employeeId: string,
  empresaId: string,
  destinatario: string,
): Promise<Reserva> {
  const { error, codigo } = await db.insertarEnEmpresa('rrhh_avisos_enviados', empresaId, {
    clave, employee_id: employeeId, destinatario,
  })
  if (!error) return 'reservada'
  if (codigo === CLAVE_DUPLICADA) return 'duplicada'
  // El mensaje puede traer detalles de la base pero no el correo ni el nombre: la fila que se insertó
  // lleva el destinatario, y Postgres no lo repite en `message`.
  // El código de Postgres ya no se imprime tampoco: el mensaje puede traer detalles de la fila.
  registrarFallo('reserva')
  return 'fallo'
}

/**
 * Anotar que el envío salió. Si falla se registra y sigue: el correo ya se mandó, y la fila ya está
 * reservada, así que lo único que se pierde es la hora de envío.
 */
export async function confirmar(db: ClienteConAmbito, clave: string): Promise<void> {
  const error = await db.escribir(
    'rrhh_avisos_enviados', clave, { enviado_el: new Date().toISOString() }, 'El aviso',
  )
  if (error) registrarFallo('anotar-envio')
}

/** Libera una reserva cuyo envío falló, para que el próximo intento la reintente. */
export async function liberar(db: ClienteConAmbito, clave: string): Promise<void> {
  const error = await db.borrar('rrhh_avisos_enviados', clave, 'El aviso')
  // Una reserva que no se liberó no se reintenta: se registra para que alguien lo vea.
  if (error) registrarFallo('liberar-reserva')
}

// ── La copia a RRHH de los accesos que se le pidieron a IT ──────────────────────

/**
 * A quién le llega la copia: las cuentas activas con rol de RRHH en el portal.
 *
 * ── Por qué del portal y no de una variable de entorno ──
 * Una dirección fija en el entorno se queda vieja el día que la persona cambia, y nadie se entera
 * hasta que alguien pregunta por qué no le llegó nada. Los roles del portal ya son la lista de
 * quién administra RRHH, y se mantienen sola desde la pantalla de administración.
 *
 * Se excluye a los inactivos: `active` revoca el acceso, y seguir mandándole el expediente de los
 * ingresos a alguien a quien se le revocó el portal sería una fuga por la puerta de atrás.
 */
export async function getDestinatariosRrhh(): Promise<string[]> {
  const sb = getSupabase()

  const { data: accesos, error } = await sb
    .from('user_portal_access')
    .select('user_id,role')
    .eq('portal_id', 'rrhh')
    .in('role', ['admin_rrhh', 'analista_rrhh'])
  if (error) throw new Error(`No se pudo leer quién administra RRHH: ${error.message}`)

  const ids = [...new Set(((accesos ?? []) as unknown as { user_id: string }[]).map(a => a.user_id))]
  if (ids.length === 0) return []

  const { data: usuarios, error: errorUsuarios } = await sb
    .from('portal_users')
    .select('email,active')
    .in('id', ids)
  if (errorUsuarios) {
    throw new Error(`No se pudo leer a los administradores de RRHH: ${errorUsuarios.message}`)
  }

  type Fila = { email: string | null; active: boolean }
  return [...new Set(
    ((usuarios ?? []) as unknown as Fila[])
      .filter(u => u.active && u.email?.trim())
      .map(u => u.email!.trim().toLowerCase()),
  )]
}

/**
 * Le manda a RRHH la copia de las gestiones que el onboarding abrió con IT.
 *
 * ── Best-effort, y por qué ──
 * A diferencia del correo de bienvenida —donde el envío ES la acción que alguien pidió— acá el
 * envío es un efecto lateral de crear los tickets. Los tickets ya se crearon y son lo que importa;
 * fallar la operación entera porque Resend no contestó dejaría a IT sin trabajo por un correo.
 *
 * Devuelve el error en vez de tragárselo: quien llama lo pone en el resultado para que la pantalla
 * pueda decir "el proceso se abrió, pero el aviso a RRHH no salió" — que es distinto de no
 * decir nada.
 */
export async function avisarOnboardingARrhh(datos: {
  colaborador: string
  fechaObjetivo: string | null
  tareas: readonly string[]
}): Promise<{ enviados: number } | { error: string }> {
  if (datos.tareas.length === 0) return { enviados: 0 }

  let destinatarios: string[]
  try {
    destinatarios = await getDestinatariosRrhh()
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo resolver a quién avisar' }
  }

  if (destinatarios.length === 0) {
    return {
      error: 'Nadie tiene rol de Recursos Humanos en el portal, así que no hay a quién mandarle ' +
        'la copia de los accesos',
    }
  }

  const contenido = correoDeOnboarding(datos, urlDelPortal())

  let enviados = 0
  const errores: string[] = []
  for (const to of destinatarios) {
    const envio = await enviarCorreo({
      to,
      subject: contenido.asunto,
      html: contenido.html,
      text: contenido.texto,
    })
    if ('error' in envio) errores.push(`${to}: ${envio.error}`)
    else enviados++
  }

  // Si al menos uno salió, RRHH está enterado: se reporta el parcial pero no como fallo.
  if (enviados === 0 && errores.length > 0) return { error: errores.join(' · ') }
  return { enviados }
}


// ── Evaluaciones de desempeño ───────────────────────────────────────────────────

/**
 * Le avisa al colaborador que tiene una evaluación para revisar y firmar.
 *
 * Best-effort y por el mismo motivo que la copia del onboarding: la evaluación YA quedó enviada —
 * eso es lo que importa y lo que el evaluador pidió— y fallar la operación entera porque Resend no
 * contestó dejaría la evaluación en borrador por un correo.
 *
 * El error se devuelve en vez de tragárselo, para que la pantalla pueda decir "se envió, pero el
 * aviso no salió", que es distinto de no decir nada.
 */
export async function avisarEvaluacionEnviada(
  evaluacion: Pick<EvaluacionParaAvisar, 'colaborador' | 'periodo' | 'email'>,
): Promise<{ enviado: boolean } | { error: string }> {
  const to = evaluacion.email.trim()
  if (!to) {
    return {
      error: `${evaluacion.colaborador} no tiene correo cargado en el padrón, así que no se le ` +
        `pudo avisar`,
    }
  }

  const contenido = correoDeEvaluacion(evaluacion, urlDelPortal())
  const envio = await enviarCorreo({
    to,
    subject: contenido.asunto,
    html: contenido.html,
    text: contenido.texto,
  })
  if ('error' in envio) return { error: envio.error }
  return { enviado: true }
}

/**
 * La empresa de cada persona del padrón que cae dentro del ámbito. Sus ids acotan por
 * `employee_id` las tablas que todavía no llevan `empresa_id`, y la empresa es la que lleva cada
 * aviso reservado.
 *
 * SIN filtro de `status`: una evaluación enviada a alguien que se dio de baja la semana pasada
 * sigue pendiente de firma, y excluirlo lo dejaría fuera del recordatorio por una razón que no
 * tiene nada que ver con la empresa.
 */
async function empresasDelPadron(db: ClienteConAmbito): Promise<Map<string, string>> {
  // Paginada por la misma razón que el padrón de los vencimientos: es el otro camino del cron, y
  // sin empresa una persona queda fuera del recordatorio de firma en silencio.
  const filas = await leerPaginado<{ id: string; empresa_id: string | null }>(
    () => db.tabla('employees', 'id,empresa_id'),
    'id',
    'No se pudo leer el padrón de tu ámbito',
  )
  return new Map(filas.flatMap(e => (e.empresa_id ? [[e.id, e.empresa_id] as const] : [])))
}

export interface ResultadoRecordatorios {
  enviados: number
  fallidos: { nombre: string; email: string; error: string; clase: ClaseFalloAviso; motivo?: MotivoFalloCorreo }[]
  omitidos: Omitido[]
  evaluados: number
}

/**
 * Recuerda las evaluaciones que llevan días enviadas y sin firmar.
 *
 * Comparte la tabla `rrhh_avisos_enviados` con el aviso de vencimiento, y con ella la misma
 * disciplina: reservar antes de enviar, liberar si el envío falla. La clave es distinta
 * (`firma_evaluacion:<id>`) así que los dos procesos no se pisan.
 *
 * ── El ámbito, en la tabla y también por el padrón ──
 * `rrhh_evaluaciones` lleva `empresa_id` desde C-B1 (`20261130000000`) y esta lectura va por
 * `clienteConAmbito`: el corte por empresa vive en la consulta de la propia tabla y ya no depende
 * de que el padrón esté bien filtrado. Se conserva además el `in('employee_id', ids)` sobre el padrón
 * del ámbito: es el segundo cerrojo, y de él sale la empresa de cada aviso. `null` es el camino del
 * cron, que corre con el ámbito de las empresas activas; ver el encabezado del archivo.
 */
export async function correrRecordatoriosDeFirma(
  hoy: string,
  ambito: Ambito | null,
  /** Con el flujo anterior en solo lectura nadie puede firmar: no hay nada que recordar. */
  soloLectura: boolean = EVALUACIONES_ANTERIORES_SOLO_LECTURA,
): Promise<ResultadoRecordatorios> {
  // Antes de resolver el ámbito o leer la base y el padrón: el cron sigue respondiendo, con ceros.
  if (soloLectura) return { enviados: 0, fallidos: [], omitidos: [], evaluados: 0 }

  const delaCorrida = await ambitoDeLaCorrida(ambito)
  const db = clienteConAmbito(delaCorrida)

  const empresaDe = await empresasDelPadron(db)
  const ids = [...empresaDe.keys()]
  // Sin nadie en el ámbito no hay nada que recordar. Se corta acá en vez de mandar un
  // `in('employee_id', [])`, que PostgREST acepta pero cuya semántica no conviene depender.
  if (ids.length === 0) return { enviados: 0, fallidos: [], omitidos: [], evaluados: 0 }

  const { data, error } = await db
    .tabla('rrhh_evaluaciones', 'id,employee_id,periodo,enviada_el,colaborador:employees(first_name,last_name,email)')
    .eq('estado', 'enviada')
    .in('employee_id', ids)
  if (error) throw new Error(`No se pudieron leer las evaluaciones enviadas: ${error.message}`)

  type Fila = {
    id: string
    employee_id: string
    periodo: string
    enviada_el: string | null
    colaborador: { first_name: string; last_name: string; email: string | null } | null
  }

  const enviadas: EvaluacionParaAvisar[] = ((data ?? []) as unknown as Fila[]).map(f => ({
    id: f.id,
    employeeId: f.employee_id,
    colaborador: f.colaborador
      ? `${f.colaborador.first_name} ${f.colaborador.last_name}`.trim()
      : 'Sin nombre',
    email: f.colaborador?.email ?? '',
    periodo: f.periodo,
    enviadaEl: f.enviada_el,
  }))

  const yaAvisados = await getClavesEnviadas(db)
  const { recordatorios, omitidos } = evaluacionesPorRecordar(enviadas, hoy, yaAvisados)
  const urlPortal = urlDelPortal()

  let enviados = 0
  const fallidos: ResultadoRecordatorios['fallidos'] = []

  // En serie, por el límite de tasa de Resend. Ver el bucle de los avisos de vencimiento.
  for (const r of recordatorios) {
    const empresaId = empresaDe.get(r.evaluacion.employeeId)
    if (!empresaId) {
      fallidos.push({ nombre: r.evaluacion.colaborador, email: r.evaluacion.email, error: SIN_EMPRESA, clase: 'sin-empresa' })
      continue
    }
    const reserva = await reservarClave(db, r.clave, r.evaluacion.employeeId, empresaId, r.evaluacion.email)
    if (reserva === 'duplicada') {
      omitidos.push({
        employeeId: r.evaluacion.employeeId,
        nombre: r.evaluacion.colaborador,
        motivo: 'ya_avisado',
      })
      continue
    }
    if (reserva === 'fallo') {
      fallidos.push({ nombre: r.evaluacion.colaborador, email: r.evaluacion.email, error: RESERVA_FALLIDA, clase: 'reserva' })
      continue
    }

    const contenido = correoDeFirmaPendiente(r, urlPortal)
    const envio = await enviarCorreo({
      to: r.evaluacion.email,
      subject: contenido.asunto,
      html: contenido.html,
      text: contenido.texto,
    })

    if ('error' in envio) {
      await liberar(db, r.clave)
      fallidos.push({
        nombre: r.evaluacion.colaborador,
        email: r.evaluacion.email,
        error: envio.error,
        clase: 'envio',
        motivo: envio.motivo,
      })
      continue
    }

    await confirmar(db, r.clave)
    enviados++
  }

  return { enviados, fallidos, omitidos, evaluados: enviadas.length }
}

// ── Avisos de plazo de los procesos de ingreso ──────────────────────────────────
//
// Van a un CARRIL (todas las personas con ese rol en la empresa del proceso), por correo: es el único
// canal que existe para IT, que no ve la campana de RRHH (`rrhh_notificaciones` es del portal de RRHH
// y su CHECK de tipos no incluye estos). Los correos no salen hasta verificar el dominio en Resend
// (pendiente a propósito); la lógica y la reserva diaria funcionan igual.

const PORTAL_DEL_CARRIL: Record<Carril, string> = { rrhh: 'rrhh', it: 'it-manager' }

/**
 * Las personas con acceso al portal de un carril, más los super admin (que entran a todo).
 * Lanza si una lectura falla: una lista incompleta dejaría a un carril sin su aviso sin que se note.
 */
async function getUsuariosConAcceso(carril: Carril): Promise<UsuarioConAcceso[]> {
  const sb = getSupabase()
  const [accesos, usuarios, empresas] = await Promise.all([
    sb.from('user_portal_access').select('user_id,role').eq('portal_id', PORTAL_DEL_CARRIL[carril]),
    sb.from('portal_users').select('id,email,active,is_super_admin'),
    sb.from('user_empresa_access').select('user_id,empresa_id'),
  ])
  for (const [nombre, r] of [
    ['los accesos al portal', accesos], ['los usuarios del portal', usuarios], ['los accesos a empresas', empresas],
  ] as const) {
    if (r.error) throw new Error(`No se pudieron leer ${nombre}: ${r.error.message}`)
  }

  const rolDe = new Map(
    ((accesos.data ?? []) as unknown as { user_id: string; role: string | null }[]).map(a => [a.user_id, a.role]),
  )
  const empresasDe = new Map<string, string[]>()
  for (const f of (empresas.data ?? []) as unknown as { user_id: string; empresa_id: string }[]) {
    empresasDe.set(f.user_id, [...(empresasDe.get(f.user_id) ?? []), f.empresa_id])
  }
  type U = { id: string; email: string | null; active: boolean; is_super_admin: boolean }
  return ((usuarios.data ?? []) as unknown as U[]).map(u => ({
    email: u.email ?? '',
    activo: u.active,
    superAdmin: u.is_super_admin,
    rol: rolDe.get(u.id) ?? null,
    empresas: empresasDe.get(u.id) ?? [],
  }))
}

async function correosDelCarril(carril: Carril, empresaId: string): Promise<string[]> {
  return destinatariosDeCarril(await getUsuariosConAcceso(carril), carril, empresaId)
}

/**
 * Le avisa a IT que un onboarding empezó o cambió de fecha.
 *
 * Best-effort y NUNCA lanza: el proceso y su fecha ya quedaron guardados, y un correo que no sale no
 * puede deshacerlos. Devuelve el error para que quien llama pueda decirlo; sin reserva diaria, porque
 * cada cambio de fecha es un hecho nuevo y no un recordatorio periódico.
 */
export async function avisarFechaDeProcesoAIt(datos: {
  empresaId: string
  colaborador: string
  fechaObjetivo: string | null
}): Promise<{ enviados: number } | { error: string }> {
  try {
    const destinatarios = await correosDelCarril('it', datos.empresaId)
    if (destinatarios.length === 0) return { enviados: 0 }
    const contenido = correoDeAvisoProceso(
      { tipo: 'proceso_fecha_cambiada', carril: 'it' },
      { colaborador: datos.colaborador, fechaObjetivo: datos.fechaObjetivo, diasRestantes: null, faltan: 0 },
      urlDelPortal(),
    )
    let enviados = 0
    const errores: string[] = []
    for (const to of destinatarios) {
      const envio = await enviarCorreo({ to, subject: contenido.asunto, html: contenido.html, text: contenido.texto })
      if ('error' in envio) errores.push(envio.error)
      else enviados++
    }
    if (enviados === 0 && errores.length > 0) return { error: errores.join(' · ') }
    return { enviados }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo avisar a IT del cambio de fecha' }
  }
}

export interface ResultadoAvisosDeProcesos {
  /** Avisos de carril que salieron (un aviso = un carril, aunque lleguen a varias personas). */
  enviados: number
  /** Los que fallaron, sin nombres ni correos: son datos del log del cron. */
  fallidos: { tipo: TipoAvisoProceso; carril: Carril; clase: ClaseFalloAviso | 'sin-destinatarios' }[]
  /** Ya reservados hoy (otra corrida o un reintento). */
  yaAvisados: number
  /** Procesos de ingreso abiertos que se evaluaron. */
  evaluados: number
}

/**
 * Los avisos diarios de plazo de los procesos de ingreso abiertos.
 *
 * Qué avisar lo decide `avisosDeProceso` (puro). Acá está el IO: leer los procesos, reservar la
 * clave del día (`proceso:<id>:<tipo>:<carril>:<hoy>`) ANTES de enviar y liberarla si el envío falla,
 * igual que los demás avisos, así que correr el job dos veces el mismo día no repite ningún correo.
 * Solo onboardings: los nombres de los avisos son de ingreso.
 *
 * `ambito` es `null` solo para el cron (ver `ambitoDeLaCorrida`). Lanza si no se pueden leer los
 * procesos: en el cron eso se tiene que ver.
 */
export async function correrAvisosDePlazoDeProcesos(
  hoy: string,
  ambito: Ambito | null,
): Promise<ResultadoAvisosDeProcesos> {
  const delaCorrida = await ambitoDeLaCorrida(ambito)
  const db = clienteConAmbito(delaCorrida)
  // Job del sistema, sin sesión: ve todos los procesos del ámbito de la corrida.
  const procesos = (await getProcesos(alcanceTodos(), delaCorrida, hoy, { abiertos: true }))
    .filter(p => p.tipo === 'onboarding')

  const resultado: ResultadoAvisosDeProcesos = { enviados: 0, fallidos: [], yaAvisados: 0, evaluados: procesos.length }
  const urlPortal = urlDelPortal()
  const correosPorCarril = new Map<string, string[]>()

  for (const p of procesos) {
    for (const aviso of avisosDeProceso(p)) {
      const falla = (clase: ClaseFalloAviso | 'sin-destinatarios') =>
        resultado.fallidos.push({ tipo: aviso.tipo, carril: aviso.carril, clase })

      const llave = `${p.empresa_id}:${aviso.carril}`
      let correos = correosPorCarril.get(llave)
      if (!correos) {
        try {
          correos = await correosDelCarril(aviso.carril, p.empresa_id)
        } catch {
          registrarFallo('corrida')
          falla('envio')
          continue
        }
        correosPorCarril.set(llave, correos)
      }
      // Sin nadie a quien avisar no se reserva: cuando alguien tenga el rol, el próximo día avisa.
      if (correos.length === 0) { falla('sin-destinatarios'); continue }

      const clave = claveAvisoProceso(p.id, aviso.tipo, aviso.carril, hoy)
      const reserva = await reservarClave(db, clave, p.employee_id, p.empresa_id, `carril:${aviso.carril}`)
      if (reserva === 'duplicada') { resultado.yaAvisados++; continue }
      if (reserva === 'fallo') { falla('reserva'); continue }

      const contenido = correoDeAvisoProceso(
        aviso,
        { colaborador: p.colaborador, fechaObjetivo: p.fecha_objetivo, diasRestantes: p.diasRestantes, faltan: p.faltan[aviso.carril] },
        urlPortal,
      )
      let salio = 0
      for (const to of correos) {
        const envio = await enviarCorreo({ to, subject: contenido.asunto, html: contenido.html, text: contenido.texto })
        if (!('error' in envio)) salio++
      }
      if (salio === 0) {
        await liberar(db, clave)
        falla('envio')
        continue
      }
      await confirmar(db, clave)
      resultado.enviados++
    }
  }

  return resultado
}
