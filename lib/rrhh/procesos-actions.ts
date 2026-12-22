'use server'
import { fechaEnHonduras } from '@/lib/fechas'
import { revalidatePath } from 'next/cache'
import { alcanzaA } from './alcance'
import { validarCorreoPersonal } from './correo-personal'
import { empresaDelColaborador } from './empresa-del-colaborador'
import { requireRrhhPerms } from './guard'
import { mensajeSinFilas } from '@/lib/empresas/escritura'
import { motivoSinEmpresaActiva, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { bloqueos, faltanPorCarril, puedeCerrar, resolverTareas } from './procesos'
import {
  getPlantilla, getProceso, getProcesoAbierto, getRealidad, getTareas, type Proceso,
} from './procesos-server'
import { avisarFechaDeProcesoAIt, avisarOnboardingARrhh } from './avisos-server'
import { getSupabase } from '@/lib/supabase/server'
import { getPortalUserByEmail, getPortalUsers } from '@/lib/portal-admin/queries'
import { quitariaElUltimoSuperAdmin, MENSAJE_ULTIMO_SUPER_ADMIN } from '@/lib/portal-admin/super-admin'
import { tareaTieneDocumento } from './checklist-firmas'
import { crearSolicitudFirma } from '@/lib/firma/actions'
import type { EstadoLaboral } from './types'

const RUTA = '/portales/rrhh'
const SUJETO_TAREA = 'La tarea'

// El último de ESTADOS_LABORALES es la baja, pero se escribe el literal y se valida con
// `satisfies`: leer «el último del ciclo de vida» en medio de un `update` obliga a ir a buscar la
// constante para saber qué se guarda. Así el valor está a la vista y el compilador igual exige
// que sea uno de los cinco.
const ESTADO_DE_BAJA = 'inactivo' satisfies EstadoLaboral

/** Los procesos crean tickets, así que la cola de IT también se revalida. */
function revalidar() {
  revalidatePath(RUTA, 'layout')
  revalidatePath('/portales/it-manager', 'layout')
}

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Escrituras de los procesos de onboarding y offboarding.
 *
 * Cada acción llama al guard ANTES de tocar la base: una server action es un endpoint HTTP real y
 * el layout no la protege.
 *
 * ── La compuerta no la salta ningún permiso ──
 * `cerrarProceso` recalcula los bloqueos **desde la base** en el momento de cerrar, y si hay
 * alguno no cierra. No es cuestión de permisos —un permiso se puede otorgar— sino de que la
 * empresa deje de pagar licencias de gente que se fue. Es la segunda regla de ese tipo del módulo,
 * junto con "nadie resuelve su propia solicitud".
 */

// ── Iniciar ─────────────────────────────────────────────────────────────────────

/**
 * Copia las tareas de la plantilla que le falten al proceso.
 *
 * Idempotente por el `unique (proceso_id, clave)`: llamarla dos veces no duplica nada. Se llama al
 * crear el proceso **y** al encontrar uno que ya existía, y eso es a propósito — si la copia se
 * cortó a medio camino la primera vez, el segundo intento la completa en vez de dejar un proceso
 * con media checklist para siempre. Es la misma decisión que el `upsert` de las ausencias.
 *
 * Las tareas llevan la empresa del PROCESO (`empresaId`), no la del ámbito de quien escribe: son
 * hijas del proceso y tienen que coincidir. `upsertarEnEmpresa` con `ignoreDuplicates` es el verbo
 * hecho para esto: un alta idempotente que nunca toca una fila existente.
 */
async function asegurarChecklist(
  ambito: Ambito,
  empresaId: string,
  procesoId: string,
  tipo: Proceso['tipo'],
): Promise<{ ok: true; agregadas: number } | { ok: false; error: string }> {
  const [plantilla, existentes] = await Promise.all([getPlantilla(tipo), getTareas(ambito, procesoId)])
  const yaEstan = new Set(existentes.map(t => t.clave))
  const faltan = plantilla.filter(p => !yaEstan.has(p.clave))
  if (faltan.length === 0) return { ok: true, agregadas: 0 }

  const error = await clienteConAmbito(ambito).upsertarEnEmpresa(
    'rrhh_proceso_tareas',
    empresaId,
    faltan.map(p => ({
      proceso_id: procesoId,
      carril: p.carril,
      clase: p.clase,
      clave: p.clave,
      titulo: p.titulo,
      orden: p.orden,
      obligatoria: p.obligatoria,
      bloquea_cierre: p.bloquea_cierre,
      ticket_type: p.ticket_type,
      tipo_documento: p.tipo_documento,
      dato_requerido: p.dato_requerido ?? '',
      plantilla_firma_id: p.plantilla_firma_id,
      plantilla_firma_nombre: p.plantilla_firma_nombre,
      plantilla_firma_tipo: p.plantilla_firma_tipo,
      plantilla_firma_codigo: p.plantilla_firma_codigo,
    })),
    { onConflict: 'proceso_id,clave', ignoreDuplicates: true },
  )
  if (error) return { ok: false, error: `No se pudo copiar la checklist: ${error}` }
  return { ok: true, agregadas: faltan.length }
}

/**
 * Pide la firma de cada tarea de clase `firma` del proceso que todavía no tenga ninguna solicitud.
 *
 * Reutiliza `crearSolicitudFirma` —la misma lógica que el botón de la bandeja: permiso, alcance,
 * plantilla activa por nombre, unicidad y correo— en vez de duplicarla. Esa acción vuelve a pedir el
 * guard y `canEdit`; para quien inicia el proceso sin ese permiso el resultado es un aviso, no un
 * fallo.
 *
 * ── Nunca falla el proceso ──
 * El proceso y su checklist ya existen: que falte el correo personal (una baja no lo exige) o que el
 * correo no salga NO los revierte. Cada problema vuelve como un texto en `avisos`, que la pantalla
 * muestra, y la tarea queda pendiente con su botón «Reemitir». Solo se piden las que NO tienen
 * solicitud: reencontrar un proceso abierto no manda un correo nuevo por tarea.
 */
async function pedirFirmasDelProceso(
  ambito: Ambito,
  employeeId: string,
  procesoId: string,
): Promise<string[]> {
  try {
    const db = clienteConAmbito(ambito)
    const { data, error } = await db
      .tabla('rrhh_proceso_tareas', 'id,titulo,plantilla_firma_id,plantilla_firma_nombre,plantilla_firma_tipo,plantilla_firma_codigo')
      .eq('proceso_id', procesoId)
      .eq('clase', 'firma')
    if (error) return [`No se pudieron leer las tareas de firma: ${error.message}`]
    const tareas = (data ?? []) as unknown as {
      id: string; titulo: string; plantilla_firma_id: string | null; plantilla_firma_nombre: string | null
      plantilla_firma_tipo: string | null; plantilla_firma_codigo: string | null
    }[]
    if (tareas.length === 0) return []

    const { data: previas, error: errorPrevias } = await db
      .tabla('rrhh_solicitudes_firma', 'proceso_tarea_id')
      .in('proceso_tarea_id', tareas.map(t => t.id))
    if (errorPrevias) return [`No se pudieron leer las firmas ya pedidas: ${errorPrevias.message}`]
    const yaPedidas = new Set(((previas ?? []) as unknown as { proceso_tarea_id: string }[]).map(s => s.proceso_tarea_id))

    const avisos: string[] = []
    for (const t of tareas.filter(t => !yaPedidas.has(t.id))) {
      if (!tareaTieneDocumento(t)) {
        avisos.push(`"${t.titulo}" no tiene un documento asignado: la firma no se pidió. Revisa la plantilla de tareas.`)
        continue
      }
      try {
        const r = await crearSolicitudFirma(employeeId, t.plantilla_firma_id ?? '', t.id)
        if (!r.ok) avisos.push(`"${t.titulo}": ${r.error}`)
      } catch (e) {
        console.error('[rrhh] no se pudo pedir la firma de una tarea', e)
        avisos.push(`"${t.titulo}": no se pudo pedir la firma. Usa «Reemitir» en la tarea.`)
      }
    }
    return avisos
  } catch (e) {
    console.error('[rrhh] no se pudieron pedir las firmas del proceso', e)
    return ['No se pudieron pedir las firmas del proceso. Usa «Reemitir» en cada tarea de firma.']
  }
}

/**
 * Inicia un proceso. Es la puerta; el índice único parcial de la base es la red.
 *
 * `fechaObjetivo` es la fecha de ingreso o de salida REAL —la que RRHH capturó— y no la de hoy. Es
 * el dato que hoy IT escucha por WhatsApp, y todo el carril de IT existe para que llegue escrito.
 *
 * Si ya hay un proceso abierto del mismo tipo **no crea el segundo**: devuelve el que existe con un
 * aviso. Dos procesos abiertos de la misma cosa son dos semáforos que se contradicen.
 *
 * ── El correo personal ──
 * Un onboarding lo EXIGE (`correoPersonal`): es a donde se mandan los accesos de quien todavía no
 * puede abrir su buzón corporativo. Se valida y se guarda en `employees.correo_personal` ANTES de
 * crear nada, así que un correo malo no deja un proceso a medias. Una baja no lo pide.
 */
export async function iniciarProceso(
  employeeId: string,
  tipo: Proceso['tipo'],
  fechaObjetivo: string | null,
  correoPersonal?: string,
): Promise<Resultado<{ id: string; yaExistia: boolean; avisos: string[] }>> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()

  if (!perms.canCreate) return { ok: false, error: 'No tenés permiso para iniciar procesos' }
  if (!alcanzaA(alcance, employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  // ── La empresa del proceso es la de la PERSONA, no la del ámbito ──
  // `db.insertar` la tomaba del ámbito y por eso LANZABA en el consolidado (ver el docstring de
  // `logActivity` en lib/it-manager/actions.ts). Acá la fila afectada es el colaborador: se lee POR el
  // ámbito —una persona de otra empresa corta acá, algo que `iniciarProceso` nunca validaba— y su
  // empresa es la del proceso, la de sus tareas y la del renglón de bitácora.
  const db = clienteConAmbito(ambito)
  const colaborador = await empresaDelColaborador(db, employeeId)
  if (!colaborador.ok) return colaborador

  // El correo se VALIDA antes de todo (un correo malo no deja nada a medias), pero se GUARDA recién
  // cuando se va a crear el proceso: repetir la llamada con un onboarding ya abierto no pisa el
  // correo que ya estaba.
  let correoValido: string | null = null
  if (tipo === 'onboarding') {
    const { data: fila, error: errorLectura } = await db.tabla('employees', 'email').eq('id', employeeId).maybeSingle()
    if (errorLectura) return { ok: false, error: errorLectura.message }
    const corporativo = (fila as { email: string | null } | null)?.email ?? ''
    const valido = validarCorreoPersonal(correoPersonal ?? '', corporativo)
    if (!valido.ok) return valido
    correoValido = valido.correo
  }

  const abierto = await getProcesoAbierto(alcance, ambito, employeeId, tipo)
  if (abierto) {
    // Se completa la checklist igual: si la copia quedó a medias, este es el intento que la cierra.
    const r = await asegurarChecklist(ambito, abierto.empresa_id, abierto.id, tipo)
    if (!r.ok) return r
    const avisos = await pedirFirmasDelProceso(ambito, employeeId, abierto.id)
    if (tipo === 'onboarding') avisos.push(...await ticketsDelOnboarding(abierto.id))
    revalidar()
    return { ok: true, id: abierto.id, yaExistia: true, avisos }
  }

  if (correoValido !== null) {
    const errorGuardado = await db.escribir(
      'employees', employeeId, { correo_personal: correoValido }, 'Ese colaborador',
    )
    if (errorGuardado) return { ok: false, error: `No se pudo guardar el correo personal: ${errorGuardado}` }
  }

  const { data, error } = await db.insertarEnEmpresa('rrhh_procesos', colaborador.empresaId, {
    employee_id: employeeId,
    tipo,
    estado: 'abierto',
    fecha_objetivo: fechaObjetivo,
    iniciado_por_email: email,
  })

  const creado = data[0] as { id: string } | undefined
  if (error || !creado) {
    return { ok: false, error: `No se pudo iniciar el proceso: ${error ?? 'sin datos'}` }
  }
  const id = creado.id

  // Proceso primero, checklist después. Si se corta en medio queda un proceso con la checklist
  // incompleta —visible, con menos tareas de las que debería— y el siguiente `iniciarProceso` la
  // completa. Al revés no hay a quién colgarle las tareas.
  const r = await asegurarChecklist(ambito, colaborador.empresaId, id, tipo)
  if (!r.ok) return r

  const { error: errorLog } = await db.insertarEnEmpresa('activity_log', colaborador.empresaId, {
    type: tipo,
    description: `${tipo === 'onboarding' ? 'Onboarding' : 'Offboarding'} iniciado` +
      `${fechaObjetivo ? ` — fecha objetivo ${fechaObjetivo}` : ''}`,
    employee_id: employeeId,
  })
  // Best-effort, mismo criterio que lib/it-manager/actions.ts: el proceso ya se creó, un fallo
  // acá no debe tumbarlo, pero tampoco desaparecer en silencio.
  if (errorLog) console.error('[rrhh] no se pudo registrar la actividad', errorLog)

  // Al final: el proceso, su checklist y su bitácora ya están, pase lo que pase con los correos.
  const avisos = await pedirFirmasDelProceso(ambito, employeeId, id)
  // Los tickets de IT salen solos, con o sin fecha: IT no debería depender de que RRHH recuerde un
  // botón. Un fallo es un aviso, no un error: el proceso y su checklist ya existen.
  if (tipo === 'onboarding') avisos.push(...await ticketsDelOnboarding(id))
  // A IT también se le avisa de la fecha: es con la que ordena su cola. Best-effort, nunca falla el alta.
  if (tipo === 'onboarding') await avisarFechaAIt(ambito, id, colaborador.empresaId, employeeId, fechaObjetivo)

  revalidar()
  return { ok: true, id, yaExistia: false, avisos }
}

/**
 * Le avisa a IT que un onboarding empezó o cambió de fecha. Solo si a IT le quedan tareas pendientes.
 *
 * «Pendiente» lo decide el motor (`resolverTareas`), nunca la columna `completada`: en las tareas de
 * IT (ticket, derivada) esa columna es siempre false, porque su estado sale del ticket o del
 * inventario. Quien ya tiene `faltan.it` calculado (`getProceso`) lo pasa en `faltanIt` y se evita
 * releer; si no, se calcula aquí con las tareas y la realidad.
 *
 * Best-effort y NUNCA lanza ni falla la acción: el proceso y su fecha ya están guardados. El fallo se
 * registra (sin datos de la persona) y nada más.
 */
async function avisarFechaAIt(
  ambito: Ambito, procesoId: string, empresaId: string, employeeId: string, fechaObjetivo: string | null,
  faltanIt?: number,
): Promise<void> {
  if (!fechaObjetivo) return
  try {
    const db = clienteConAmbito(ambito)
    const [pendientesIt, { data }] = await Promise.all([
      faltanIt !== undefined
        ? Promise.resolve(faltanIt)
        : Promise.all([getTareas(ambito, procesoId), getRealidad(ambito, employeeId)])
            .then(([tareas, realidad]) => faltanPorCarril(resolverTareas(tareas, realidad)).it),
      db.tabla('employees', 'first_name,last_name').eq('id', employeeId).maybeSingle(),
    ])
    // Solo si a IT todavía le queda algo por hacer: avisarle la fecha a quien ya terminó es ruido.
    if (pendientesIt === 0) return
    const fila = data as { first_name: string; last_name: string } | null
    const aviso = await avisarFechaDeProcesoAIt({
      empresaId,
      colaborador: fila ? `${fila.first_name} ${fila.last_name}`.trim() : 'Un colaborador',
      fechaObjetivo,
    })
    if ('error' in aviso) console.error('[rrhh] el aviso a IT de la fecha del proceso no salió')
  } catch {
    console.error('[rrhh] no se pudo avisar a IT de la fecha del proceso')
  }
}

/**
 * Cambia la fecha de ingreso (o salida) de un proceso abierto y, si es un onboarding con tareas de
 * IT, le avisa a IT. La fecha vacía no se admite: quitarla dejaría al proceso sin plazo y sin avisos.
 */
export async function cambiarFechaProceso(procesoId: string, fechaObjetivo: string): Promise<Resultado> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tienes permiso para cambiar la fecha del proceso' }

  const fecha = fechaObjetivo.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) {
    return { ok: false, error: 'Escribe una fecha válida (AAAA-MM-DD)' }
  }
  // El consolidado es de solo lectura: la pantalla no ofrece el cambio, y el servidor tampoco lo acepta.
  const sinEmpresa = motivoSinEmpresaActiva(ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const proceso = await getProceso(alcance, ambito, procesoId, fechaEnHonduras())
  if (!proceso) return { ok: false, error: 'El proceso no existe o está fuera de tu alcance' }
  if (proceso.estadoReal === 'completado' || proceso.estadoReal === 'cancelado') {
    return { ok: false, error: 'Un proceso cerrado no cambia de fecha' }
  }
  if (proceso.fecha_objetivo === fecha) return { ok: true }

  const error = await clienteConAmbito(ambito).escribir(
    'rrhh_procesos', procesoId, { fecha_objetivo: fecha }, 'El proceso',
  )
  if (error) return { ok: false, error: `No se pudo cambiar la fecha: ${error}` }

  // Bitácora, como en `iniciarProceso`: best-effort, el cambio ya se guardó.
  const { error: errorLog } = await clienteConAmbito(ambito).insertarEnEmpresa('activity_log', proceso.empresaId, {
    type: proceso.tipo,
    description: `Fecha objetivo cambiada de ${proceso.fecha_objetivo ?? 'sin fecha'} a ${fecha}`,
    employee_id: proceso.employee_id,
  })
  if (errorLog) console.error('[rrhh] no se pudo registrar la actividad', errorLog)

  if (proceso.tipo === 'onboarding') {
    await avisarFechaAIt(ambito, procesoId, proceso.empresaId, proceso.employee_id, fecha, proceso.faltan.it)
  }
  revalidar()
  return { ok: true }
}

// ── Materializar los tickets del carril de IT ───────────────────────────────────

/**
 * Crea un ticket por cada tarea de clase `ticket` del carril de IT que no tenga uno.
 *
 * ── Idempotente por el ORDEN, no por un unique ──
 * `tickets` no tiene ninguna restricción que impida crear dos iguales, así que la garantía la da la
 * secuencia: se crea el ticket y **se escribe `ticket_id` inmediatamente después**, tarea por
 * tarea. Un reintento a media máquina retoma en la primera tarea sin ticket y no duplica trabajo en
 * la cola de IT. Es la misma disciplina que el `upsert` de las ausencias, con otra herramienta.
 *
 * Si un ticket se crea y falla el update del `ticket_id`, queda un ticket huérfano en la cola: eso
 * se ve y se cancela. Al revés —marcar la tarea y no crear el ticket— dejaría a IT sin el trabajo
 * y a RRHH creyendo que ya lo pidió.
 */
export async function materializarTickets(
  procesoId: string,
): Promise<Resultado<{ creados: number; avisoRrhh?: string }>> {
  const { perms } = await requireRrhhPerms()

  // `canTicket` es el permiso que la matriz de roles reserva para esto desde el Incremento 0.
  if (!perms.canTicket) {
    return { ok: false, error: 'No tenés permiso para abrir tickets en la cola de IT' }
  }

  const r = await crearTicketsPendientes(procesoId)
  if (r.ok) revalidar()
  return r
}

/**
 * Crea los tickets pendientes de un proceso. Es el cuerpo que antes vivía en `materializarTickets`,
 * sin cambios de comportamiento para quien lo llama a mano.
 *
 * NO comprueba `canTicket`: lo hace cada puerta de entrada. `materializarTickets` lo exige; el
 * camino automático corre dentro de `iniciarProceso` (que exige `canCreate`) o de
 * `asegurarTicketsDelDetalle` (que exige `canTicket`). Sí resuelve el proceso con el alcance y el
 * ámbito de la sesión, así que nunca toca un proceso ajeno.
 *
 * Tampoco revalida: se puede llamar mientras se renderiza una página, donde `revalidatePath` está
 * prohibido; cada llamador revalida si le toca.
 */
async function crearTicketsPendientes(
  procesoId: string,
): Promise<Resultado<{ creados: number; avisoRrhh?: string }>> {
  const { email, alcance, ambito } = await requireRrhhPerms()

  const hoy = fechaEnHonduras()
  const proceso = await getProceso(alcance, ambito, procesoId, hoy)
  if (!proceso) return { ok: false, error: 'El proceso no existe o está fuera de tu alcance' }
  if (proceso.estado === 'completado' || proceso.estado === 'cancelado') {
    return { ok: false, error: 'El proceso ya está cerrado: no se le pueden abrir tickets nuevos' }
  }

  const tareas = await getTareas(ambito, procesoId)
  const pendientes = tareas.filter(t => t.clase === 'ticket' && t.ticket_id === null)
  if (pendientes.length === 0) return { ok: true, creados: 0 }

  const db = clienteConAmbito(ambito)
  const esAlta = proceso.tipo === 'onboarding'
  const cuando = proceso.fecha_objetivo
    ? `${esAlta ? 'Ingreso' : 'Salida'}: ${proceso.fecha_objetivo}`
    : `Sin fecha ${esAlta ? 'de ingreso' : 'de salida'} definida`

  let creados = 0
  const fallos: string[] = []
  for (const t of pendientes) {
    // La empresa del ticket es la del COLABORADOR del proceso (§2 del diseño: el ticket es de
    // quien lo necesita, no de quien lo pide) — `proceso.empresaId`, ya resuelto por `getProceso`
    // en el mismo join que el nombre y la sede, no la del ámbito de quien materializa. Con
    // `db.insertar` esto rompía en el consolidado (`empresaParaEscribir` lanza con `tipo:
    // 'varias'`) aunque RRHH sí puede materializar tickets en consolidado, a diferencia de IT
    // Manager creando uno suelto.
    const { data, error } = await db.insertarEnEmpresa('tickets', proceso.empresaId, {
      // El título lleva la persona y la fecha: es como IT se entera del ingreso real sin que
      // nadie le escriba. La tabla `tickets` no se tocó, así que el dato viaja en el texto.
      title: `${t.titulo} — ${proceso.colaborador}`,
      description:
        `${esAlta ? 'Onboarding' : 'Offboarding'} de ${proceso.colaborador}` +
        `${proceso.sede ? ` (${proceso.sede})` : ''}. ${cuando}. ` +
        `Solicitado desde Recursos Humanos por ${email}.`,
      // Los `type` que YA acepta el CHECK de tickets: así estos caen en los filtros y los
      // tableros que IT usa hoy, y su SLA aplica sin cambios.
      type: t.ticket_type || 'acceso',
      status: 'abierto',
      priority: 'media',
      employee_id: proceso.employee_id,
      created_by: email,
    })

    if (error || data.length === 0) {
      fallos.push(`"${t.titulo}": ${error ?? 'sin datos'}`)
      continue
    }
    const ticketId = (data[0] as { id: string }).id

    // ── La guarda contra la carrera ──
    // Dos ejecuciones paralelas (doble clic, el botón justo después de la creación automática, dos
    // personas abriendo el detalle) pueden leer la misma tarea como pendiente y crear cada una su
    // ticket. El vínculo se escribe CONDICIONADO a `ticket_id IS NULL`: solo una gana. La que
    // pierde (cero filas) cancela el ticket que acaba de crear —así se descartan los tickets en
    // este repo: nunca se borran— y la tarea conserva el del ganador. Una tarea que falla no aborta
    // las demás: sus problemas se juntan y se reportan al final.
    const errorVinculo = await db.escribir(
      'rrhh_proceso_tareas',
      t.id,
      { ticket_id: ticketId },
      SUJETO_TAREA,
      { ticket_id: null },
    )

    if (errorVinculo === mensajeSinFilas(SUJETO_TAREA)) {
      const errorCancelar = await db.escribir('tickets', ticketId, { status: 'cancelado' }, 'El ticket')
      if (errorCancelar) {
        console.error('[rrhh] ticket huérfano tras perder la carrera', ticketId, errorCancelar)
        fallos.push(
          `"${t.titulo}": otro proceso la vinculó antes y el ticket sobrante no se pudo cancelar ` +
            `(${errorCancelar}); cancélalo en IT`,
        )
      }
      continue
    }
    if (errorVinculo) {
      fallos.push(
        `El ticket de "${t.titulo}" se creó pero no quedó vinculado a la tarea: ${errorVinculo}; ` +
          'el ticket suelto se puede cancelar en IT',
      )
      continue
    }
    creados++
  }

  if (fallos.length > 0) {
    return {
      ok: false,
      error: `Se crearon ${creados} de ${pendientes.length} tickets. ${fallos.join('. ')}. ` +
        'Reintenta: los ya creados no se duplican.',
    }
  }

  // ── La copia a RRHH ──
  //
  // Acordado en la reunión del 3 de septiembre: Recursos Humanos recibe copia de la creación de
  // correos y accesos para poder seguir la inducción. Va DESPUÉS del bucle y no dentro: un solo
  // correo con las gestiones del ingreso, no uno por ticket.
  //
  // Sólo en las altas. Una baja también abre tickets, pero ahí la copia no le sirve a nadie: RRHH
  // es quien inició la baja y ya sabe qué pidió.
  //
  // Es best-effort a propósito: los tickets ya están creados y son lo que importa. Si el correo no
  // sale, se DICE en el resultado —la pantalla lo muestra— en vez de fallar la operación entera
  // por un aviso, o de callarlo y que nadie se entere de que la copia nunca llegó.
  let avisoRrhh: string | undefined
  if (esAlta) {
    const aviso = await avisarOnboardingARrhh({
      colaborador: proceso.colaborador,
      fechaObjetivo: proceso.fecha_objetivo,
      tareas: pendientes.map(t => t.titulo),
    })
    if ('error' in aviso) avisoRrhh = aviso.error
  }

  return { ok: true, creados, avisoRrhh }
}

/**
 * Reintento al abrir el detalle: si un onboarding abierto tiene tareas de ticket sin ticket (la
 * creación automática de `iniciarProceso` falló, o es un proceso anterior a ella), se crean ahora.
 *
 * Solo para quien puede abrir tickets (`canTicket`): IT y los roles de solo lectura abren el detalle
 * sin que se les cree nada. Nunca lanza: el detalle se abre igual aunque el reintento falle.
 * No revalida (corre durante el render); la página relee el proceso después.
 */
export async function asegurarTicketsDelDetalle(procesoId: string): Promise<void> {
  try {
    const { perms, alcance, ambito } = await requireRrhhPerms()
    if (!perms.canTicket) return
    const proceso = await getProceso(alcance, ambito, procesoId, fechaEnHonduras())
    if (!proceso || proceso.tipo !== 'onboarding' || proceso.estado !== 'abierto') return
    const r = await crearTicketsPendientes(procesoId)
    if (!r.ok) console.error('[rrhh] reintento de tickets del onboarding', r.error)
    else if (r.avisoRrhh) console.error('[rrhh] la copia a RRHH del reintento de tickets no salió', r.avisoRrhh)
  } catch (e) {
    console.error('[rrhh] no se pudo reintentar la creación de tickets', e)
  }
}

/** Crea los tickets del onboarding recién iniciado; un fallo vuelve como aviso, nunca como error. */
async function ticketsDelOnboarding(procesoId: string): Promise<string[]> {
  try {
    const r = await crearTicketsPendientes(procesoId)
    if (!r.ok) return [`Los tickets de IT no se crearon: ${r.error.replace(/\.$/, '')}. Puedes reintentarlo desde el detalle del proceso.`]
    // La copia a RRHH es un extra: con el correo sin verificar cada onboarding la fallaría y un éxito
    // se leería como fallo parcial. Se registra; el aviso visible queda para el botón manual.
    if (r.avisoRrhh) console.error('[rrhh] la copia a RRHH de los tickets del onboarding no salió', r.avisoRrhh)
    return []
  } catch (e) {
    console.error('[rrhh] no se pudieron crear los tickets del onboarding', e)
    return ['Los tickets de IT no se crearon. Puedes reintentarlo desde el detalle del proceso.']
  }
}

// ── Las tareas declarativas ─────────────────────────────────────────────────────

async function tareaDelAlcance(
  tareaId: string,
): Promise<
  | { ok: true; email: string; ambito: Ambito; proceso: string; clase: string; titulo: string }
  | { ok: false; error: string }
> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para modificar tareas' }

  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_proceso_tareas', 'id,clase,titulo,proceso_id')
    .eq('id', tareaId)
    .maybeSingle()

  if (error) return { ok: false, error: `No se pudo leer la tarea: ${error.message}` }
  if (!data) return { ok: false, error: 'La tarea no existe' }

  const fila = data as unknown as { clase: string; titulo: string; proceso_id: string }

  // El alcance se comprueba a través del proceso: la tarea no tiene `employee_id` propio, y
  // `getProceso` ya aplica el filtro en la misma consulta que el id.
  const hoy = fechaEnHonduras()
  const proceso = await getProceso(alcance, ambito, fila.proceso_id, hoy)
  if (!proceso) return { ok: false, error: 'Esa tarea pertenece a un proceso fuera de tu alcance' }
  // Un proceso cerrado o cancelado es historia: marcar o desmarcar sus tareas reescribiría la
  // checklist de algo que ya se dio por terminado.
  if (proceso.estado === 'completado') return { ok: false, error: 'El proceso ya está cerrado: sus tareas no se modifican' }
  if (proceso.estado === 'cancelado') return { ok: false, error: 'El proceso está cancelado: sus tareas no se modifican' }

  return { ok: true, email, ambito, proceso: fila.proceso_id, clase: fila.clase, titulo: fila.titulo }
}

/**
 * Marca una tarea DECLARATIVA como hecha.
 *
 * Las otras dos clases se rechazan con el motivo, no con un "no se puede":
 *   derivada → se comprueba contra el inventario; marcarla sería la casilla que miente.
 *   ticket   → se cierra cerrando el ticket en la cola de IT.
 *   subida   → se cierra subiendo el documento; firma → cuando la persona firma.
 *
 * La base además lo impide para las derivadas (hay un CHECK), así que esto es la puerta y el CHECK
 * es la red — igual que el índice único de los procesos.
 */
export async function completarTarea(tareaId: string, notas = ''): Promise<Resultado> {
  const ctx = await tareaDelAlcance(tareaId)
  if (!ctx.ok) return ctx

  if (ctx.clase === 'derivada') {
    return {
      ok: false,
      error: `"${ctx.titulo}" se comprueba contra el inventario de IT Manager, no se marca a mano. ` +
        `Se cierra sola cuando el inventario lo refleje.`,
    }
  }
  if (ctx.clase === 'ticket') {
    return {
      ok: false,
      error: `"${ctx.titulo}" se cierra resolviendo su ticket en la cola de IT, no marcándola acá.`,
    }
  }

  if (ctx.clase === 'subida') {
    return {
      ok: false,
      error: `"${ctx.titulo}" se cierra subiendo el documento en el expediente de la persona, no marcándola acá.`,
    }
  }
  if (ctx.clase === 'firma') {
    return {
      ok: false,
      error: `"${ctx.titulo}" se cierra cuando la persona firma el documento, no marcándola acá.`,
    }
  }

  const error = await clienteConAmbito(ctx.ambito).escribir(
    'rrhh_proceso_tareas',
    tareaId,
    {
      completada: true,
      completada_el: new Date().toISOString(),
      completada_por_email: ctx.email,
      notas: notas.trim(),
    },
    'La tarea',
  )

  if (error) return { ok: false, error: `No se pudo marcar la tarea: ${error}` }
  revalidar()
  return { ok: true }
}

/** Desmarca una declarativa. Una casilla que no se puede desmarcar es una trampa. */
export async function desmarcarTarea(tareaId: string): Promise<Resultado> {
  const ctx = await tareaDelAlcance(tareaId)
  if (!ctx.ok) return ctx
  if (ctx.clase !== 'declarativa') {
    return { ok: false, error: `"${ctx.titulo}" no se marca a mano, así que tampoco se desmarca.` }
  }

  const error = await clienteConAmbito(ctx.ambito).escribir(
    'rrhh_proceso_tareas',
    tareaId,
    { completada: false, completada_el: null, completada_por_email: '' },
    'La tarea',
  )

  if (error) return { ok: false, error: `No se pudo desmarcar la tarea: ${error}` }
  revalidar()
  return { ok: true }
}

// ── Cerrar: la compuerta ────────────────────────────────────────────────────────

/**
 * Cierra el proceso, si se puede.
 *
 * ── Se recalcula desde la BASE, no desde lo que la pantalla traía ──
 * Entre que se pintó la pantalla y el clic pudo pasar cualquier cosa: alguien pudo reasignarle una
 * licencia. Es el mismo motivo por el que la aprobación de vacaciones revalida el saldo en vez de
 * confiar en el número con el que se pidió.
 *
 * ── Al completar un offboarding, la persona queda inactiva ──
 * Y `estado_laboral` pasa a `'inactivo'` junto con `status`. Cierra el hallazgo §4-ter del cierre
 * del Incremento 2: hoy la baja de IT deja el estado fino de RRHH en `'activo'`, o sea dos columnas
 * diciendo cosas distintas de la misma persona.
 *
 * `end_date` toma la **fecha objetivo del proceso** —la fecha real de salida— y no la de hoy, que
 * es lo que escribe `confirmOffboarding` de IT Manager. La liquidación se calcula sobre la fecha
 * real, no sobre el día en que alguien se acordó de cerrar el trámite.
 */
export async function cerrarProceso(procesoId: string): Promise<Resultado> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para cerrar procesos' }

  const hoy = fechaEnHonduras()
  const proceso = await getProceso(alcance, ambito, procesoId, hoy)
  if (!proceso) return { ok: false, error: 'El proceso no existe o está fuera de tu alcance' }
  if (proceso.estado === 'completado') return { ok: false, error: 'El proceso ya está cerrado' }
  if (proceso.estado === 'cancelado') return { ok: false, error: 'El proceso está cancelado' }

  // La checklist se completa ANTES de mirar los bloqueos. Un proceso que quedó con la checklist a
  // medias (la copia se cortó, o la plantilla ganó tareas después) no tiene las tareas que bloquean:
  // sin esto `bloqueos` solo recorre las que existen y una baja con equipos sin devolver se cerraba.
  const checklist = await asegurarChecklist(ambito, proceso.empresaId, procesoId, proceso.tipo)
  if (!checklist.ok) return checklist

  // Se recalcula todo acá, contra la base. No se usa nada de lo que trajo la pantalla.
  const [tareas, realidad] = await Promise.all([getTareas(ambito, procesoId), getRealidad(ambito, proceso.employee_id)])
  const bl = bloqueos(tareas, realidad)
  const decision = puedeCerrar(resolverTareas(tareas, realidad), bl)
  if (!decision.ok) return { ok: false, error: decision.error }

  const db = clienteConAmbito(ambito)

  // ── La baja también cierra el acceso al portal ──
  // Sin esto la persona quedaba inactiva en el padrón pero `portal_users.active` seguía en true y el
  // guard de cada módulo la dejaba entrar. Se comprueba ANTES de escribir nada: dar de baja al único
  // super administrador activo dejaría el portal sin nadie que lo administre (la base lo impide con
  // un trigger), y es mejor frenar aquí con un mensaje claro que a medio camino.
  let accesoADesactivar: string | null = null
  if (proceso.tipo === 'offboarding') {
    const { data: emp } = await db.tabla('employees', 'email').eq('id', proceso.employee_id).maybeSingle()
    const correo = (emp?.email as string | null | undefined)?.trim().toLowerCase()
    const usuario = correo ? await getPortalUserByEmail(correo) : null
    if (usuario && usuario.active) {
      if (quitariaElUltimoSuperAdmin(await getPortalUsers(), usuario.id, { active: false })) {
        return { ok: false, error: `${MENSAJE_ULTIMO_SUPER_ADMIN} (Es el único super administrador activo.)` }
      }
      accesoADesactivar = usuario.id
    }
  }

  // ── El orden, elegido por cómo falla ──
  // Primero la persona, después el proceso. Si se corta en medio queda alguien inactivo con su
  // proceso de baja aún abierto: se ve y se reintenta. Al revés quedaría un offboarding
  // "completado" de alguien que el sistema sigue considerando activo — la respuesta equivocada, en
  // silencio, y justo la que la planilla leería.
  //
  // ── Y por eso la baja tiene que COMPROBAR que tocó la fila ──
  // El ámbito del cliente impide dar de baja a alguien de otra empresa, pero un update acotado que
  // no encuentra la fila devuelve `error: null`: sin contar las filas afectadas, la baja no se
  // aplicaba y el proceso se marcaba `completado` igual — exactamente el estado que el párrafo de
  // arriba existe para evitar. Se corta antes de tocar `rrhh_procesos`. Ver lib/empresas/cliente.ts.
  if (proceso.tipo === 'offboarding') {
    const errorBaja = await db.escribir(
      'employees',
      proceso.employee_id,
      { status: 'inactive', end_date: proceso.fecha_objetivo ?? hoy, estado_laboral: ESTADO_DE_BAJA },
      'El colaborador de este proceso',
    )
    if (errorBaja) return { ok: false, error: `No se pudo dar de baja al colaborador: ${errorBaja}` }

    if (accesoADesactivar) {
      const { error: errorAcceso } = await getSupabase()
        .from('portal_users')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('id', accesoADesactivar)
      // El proceso sigue abierto: reintentar cierra el acceso (la baja del padrón es idempotente).
      if (errorAcceso) {
        console.error('[rrhh] no se pudo desactivar el acceso al portal', errorAcceso.message)
        return { ok: false, error: 'El colaborador quedó dado de baja pero no se pudo desactivar su acceso al portal. Vuelve a intentar el cierre.' }
      }
    }
  }

  const error = await db.escribir(
    'rrhh_procesos',
    procesoId,
    { estado: 'completado', cerrado_el: new Date().toISOString() },
    'El proceso',
  )

  if (error) return { ok: false, error: `No se pudo cerrar el proceso: ${error}` }

  // La empresa del renglón es la del COLABORADOR (viene en el join de `getProceso`), no la del
  // ámbito: con `db.insertar` esto LANZABA en el consolidado, y era el peor caso de todos — la baja
  // y el cierre ya estaban aplicados, el usuario veía un error, reintentaba y recibía "El proceso ya
  // está cerrado". Ver el docstring de `logActivity` en lib/it-manager/actions.ts.
  const { error: errorLog } = await db.insertarEnEmpresa('activity_log', proceso.empresaId, {
    type: proceso.tipo,
    description: `${proceso.tipo === 'onboarding' ? 'Onboarding' : 'Offboarding'} completado de ` +
      `${proceso.colaborador}`,
    employee_id: proceso.employee_id,
  })
  // Best-effort, mismo criterio que lib/it-manager/actions.ts: el proceso ya se cerró, un fallo
  // acá no debe tumbarlo, pero tampoco desaparecer en silencio.
  if (errorLog) console.error('[rrhh] no se pudo registrar la actividad', errorLog)

  revalidar()
  return { ok: true }
}

/**
 * Cancela un proceso: la contratación que no se concretó, la renuncia que se retiró.
 *
 * No pasa por la compuerta —no hay nada que verificar en algo que no va a ocurrir— pero exige un
 * motivo. Un proceso cancelado sin explicación es indistinguible de uno abandonado.
 */
export async function cancelarProceso(procesoId: string, motivo: string): Promise<Resultado> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tenés permiso para cancelar procesos' }
  if (!motivo.trim()) return { ok: false, error: 'Escribí el motivo de la cancelación' }

  const hoy = fechaEnHonduras()
  const proceso = await getProceso(alcance, ambito, procesoId, hoy)
  if (!proceso) return { ok: false, error: 'El proceso no existe o está fuera de tu alcance' }
  if (proceso.estado === 'completado') {
    return { ok: false, error: 'Un proceso ya completado no se cancela' }
  }
  // Cancelar de nuevo pisaría el motivo y la fecha de la primera cancelación.
  if (proceso.estado === 'cancelado') {
    return { ok: false, error: 'El proceso ya está cancelado' }
  }

  const error = await clienteConAmbito(ambito).escribir(
    'rrhh_procesos',
    procesoId,
    {
      estado: 'cancelado',
      cerrado_el: new Date().toISOString(),
      notas: `Cancelado por ${email}: ${motivo.trim()}`,
    },
    'El proceso',
  )

  if (error) return { ok: false, error: `No se pudo cancelar el proceso: ${error}` }
  revalidar()
  return { ok: true }
}
