'use server'
import { revalidatePath } from 'next/cache'
import { auth } from '@/auth'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import { falla } from './errores'
import { empresaParaEscribir, ambitoUna } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { empresaDelSolicitante } from '@/lib/empresas/guard'
import { ticketCrearSchema, ticketEditarSchema, ticketPublicoSchema, comentarioSchema, idSchema, primerError } from './schemas'
import { debeNotificar, notificarTicket } from './notificaciones'
import type { TicketPriority } from './types'

export type Resultado = { error?: string; success?: true; number?: number }

const revalidate = async () => {
  revalidatePath('/portales/it-manager', 'layout')
  await notifyITManagerChange()
}

const NO_AUTORIZADO = { error: 'No tienes permiso para esta acción' }
const RUTA_TICKETS = '/portales/it-manager/tickets'

/**
 * El §2 del diseño, mirado desde los tickets: si un ticket nace o se reasigna con un empleado,
 * tiene que ser de la MISMA empresa que el ticket. Sin este corte se podía colgar (o reasignar) un
 * ticket a alguien de otra empresa con solo conocer su id — el mismo cruce que
 * `lib/it-manager/actions.ts` cierra para equipos y licencias.
 */
const CRUCE_TICKET = 'El ticket y el usuario son de empresas distintas: no se puede asignar entre empresas.'

/**
 * Identidad de quien actúa, tomada de la sesión. Antes el autor de un
 * comentario y el `created_by` de un ticket se escribían a mano en un input:
 * fricción innecesaria y falsificable, con el usuario ya autenticado.
 */
async function identidad(): Promise<{ nombre: string; email: string } | null> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return null
  return { nombre: session?.user?.name?.trim() || email, email }
}

/**
 * Registra un movimiento del ticket. `actor` es el correo de la sesión.
 *
 * ── La empresa del renglón sale de la FILA AFECTADA, no del ámbito ──
 * Un renglón de `activity_log` pertenece a la empresa del TICKET, no a la empresa "activa" de
 * quien actuó. `db.insertar` (que sí toma la del ámbito) LANZA en consolidado —ver el docstring de
 * `logActivity` en `lib/it-manager/actions.ts`, mismo bug— y por eso esto recibe `empresaId` como
 * parámetro, ya resuelto por quien llama, y usa `insertarEnEmpresa`.
 *
 * Antes esta función no ponía NINGÚN `empresa_id`: con la columna NOT NULL desde la Task 3, ese
 * insert fallaba con 23502 en CUALQUIER ámbito, no solo en consolidado — crear, editar, borrar y
 * comentar tickets estaban rotos, alta pública de Soporte incluida. Ver el reporte de esta tarea.
 *
 * Best-effort: un fallo se loguea pero no tumba la mutación que ya ocurrió.
 */
async function logTicket(
  db: ClienteConAmbito,
  empresaId: string | null | undefined,
  actor: string,
  type: 'ticket_create' | 'ticket_update' | 'ticket_delete' | 'ticket_comment',
  description: string,
  employeeId?: string | null,
) {
  const { error } = await db.insertarEnEmpresa('activity_log', empresaId, {
    type, description, employee_id: employeeId ?? null, actor_email: actor,
  })
  if (error) console.error('[it-manager] no se pudo registrar la actividad del ticket', error)
}

/** El `number` recién asignado por `ticket_number_seq`, leído después del insert. */
async function numeroDe(db: ClienteConAmbito, id: string): Promise<number> {
  const { data } = await db.tabla('tickets', 'number').eq('id', id).maybeSingle()
  return (data?.number as number | undefined) ?? 0
}

export async function createTicket(input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const parsed = ticketCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const quien = await identidad()
  const db = clienteConAmbito(ambito)

  // La barrera de creación en consolidado, igual que createAsset/createLicense: no hay empresa
  // que adivinar. Se resuelve ANTES del corte de abajo para comparar contra la empresa real.
  const empresaTicket = empresaParaEscribir(ambito)

  if (parsed.data.employee_id) {
    const { data: emp } = await db.tabla('employees', 'empresa_id').eq('id', parsed.data.employee_id).maybeSingle()
    if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }
    if (emp.empresa_id !== empresaTicket) return { error: CRUCE_TICKET }
  }

  const { data, error, empresa } = await db.insertar('tickets', {
    ...parsed.data,
    status: 'abierto',
    created_by: quien?.nombre ?? email,
    created_by_email: email,
  })
  if (error) return falla({ message: error }, { porDefecto: 'No se pudo crear el ticket.' })
  const nuevo = data[0] as { id: string }
  const number = await numeroDe(db, nuevo.id)

  await logTicket(db, empresa, email, 'ticket_create', `Ticket #${number} creado: ${parsed.data.title}`, parsed.data.employee_id)

  if (debeNotificar(parsed.data.priority, 'ticket_creado')) {
    await notificarTicket({
      evento: 'ticket_creado',
      numero: number,
      titulo: parsed.data.title,
      prioridad: parsed.data.priority,
      tipo: parsed.data.type,
      sede: '',
      reportado_por: quien?.nombre ?? email,
      url: RUTA_TICKETS,
    })
  }

  await revalidate()
  return { success: true, number }
}

export async function updateTicket(id: string, input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = ticketEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const db = clienteConAmbito(ambito)

  // Leído y acotado ANTES de escribir: sin este corte, un `update` acotado por ámbito que no
  // encuentra su fila devuelve `error: null` (éxito silencioso). Ver lib/empresas/escritura.ts.
  const { data: antes } = await db
    .tabla('tickets', 'empresa_id,number,title,status,priority,type,employee_id')
    .eq('id', id)
    .maybeSingle()
  if (!antes) return { error: 'El ticket indicado no existe o está fuera de tu ámbito' }

  // Reasignar el ticket a alguien de otra empresa es el mismo cruce que assignAsset/assignLicense
  // cierran del otro lado. Ver CRUCE_TICKET arriba.
  if (parsed.data.employee_id) {
    const { data: emp } = await db.tabla('employees', 'empresa_id').eq('id', parsed.data.employee_id).maybeSingle()
    if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }
    if (emp.empresa_id !== antes.empresa_id) return { error: CRUCE_TICKET }
  }

  const update: Record<string, unknown> = { ...parsed.data, updated_at: new Date().toISOString() }
  if (parsed.data.status === 'resuelto') update.resolved_at = new Date().toISOString()
  if (parsed.data.status && parsed.data.status !== 'resuelto') update.resolved_at = null

  const error = await db.escribir('tickets', id, update, 'Ese ticket')
  if (error) return { error }

  const detalle = parsed.data.status && parsed.data.status !== antes.status
    ? `Ticket #${antes.number} pasó de ${antes.status} a ${parsed.data.status}`
    : `Ticket #${antes.number} actualizado (${Object.keys(parsed.data).join(', ')})`
  await logTicket(db, antes.empresa_id, email, 'ticket_update', detalle, antes.employee_id)

  if (parsed.data.status === 'escalado' && antes.status !== 'escalado') {
    await notificarTicket({
      evento: 'ticket_escalado',
      numero: antes.number,
      titulo: antes.title,
      prioridad: parsed.data.priority ?? antes.priority,
      tipo: antes.type,
      sede: '',
      reportado_por: email,
      url: RUTA_TICKETS,
    })
  }

  await revalidate()
  return { success: true }
}

export async function deleteTicket(id: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const db = clienteConAmbito(ambito)

  // Leído ANTES de borrar, mismo motivo que updateTicket: sin este corte, borrar un id de otra
  // empresa (o inexistente) devolvía éxito sin haber borrado nada, y el log decía "eliminado"
  // sobre un ticket que sigue ahí (con "#?" en el título, porque `antes` nunca se comprobaba).
  const { data: antes } = await db.tabla('tickets', 'empresa_id,number,title').eq('id', id).maybeSingle()
  if (!antes) return { error: 'El ticket indicado no existe o está fuera de tu ámbito' }

  const error = await db.borrar('tickets', id, 'Ese ticket')
  if (error) return { error }

  await logTicket(db, antes.empresa_id, email, 'ticket_delete', `Ticket #${antes.number} eliminado: ${antes.title}`)
  await revalidate()
  return { success: true }
}

export async function addComment(input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const parsed = comentarioSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const quien = await identidad()
  const db = clienteConAmbito(ambito)

  // El ticket, leído ANTES: `ticket_comments` tiene su PROPIA `empresa_id` (Task 3), así que sin
  // esta lectura no hay de dónde sacarla — y un `ticket_id` de otra empresa (o inexistente) no
  // puede colgar un comentario que nadie de esa empresa vería.
  const { data: ticket } = await db
    .tabla('tickets', 'empresa_id,number,employee_id')
    .eq('id', parsed.data.ticket_id)
    .maybeSingle()
  if (!ticket) return { error: 'El ticket indicado no existe o está fuera de tu ámbito' }

  const { error } = await db.insertarEnEmpresa('ticket_comments', ticket.empresa_id, {
    ticket_id: parsed.data.ticket_id,
    author: quien?.nombre ?? email,
    message: parsed.data.message,
  })
  if (error) return falla({ message: error }, { porDefecto: 'No se pudo guardar el comentario.' })

  // Best-effort, igual que antes: el comentario ya quedó guardado, así que un fallo acá no debe
  // tumbar la acción.
  const errorTocar = await db.escribir('tickets', parsed.data.ticket_id, { updated_at: new Date().toISOString() }, 'Ese ticket')
  if (errorTocar) console.error('[it-manager] no se pudo actualizar updated_at del ticket', errorTocar)

  await logTicket(db, ticket.empresa_id, email, 'ticket_comment', `Comentario en el ticket #${ticket.number}`, ticket.employee_id)

  await revalidate()
  return { success: true }
}

/**
 * Alta desde /portales/soporte. Intencionalmente sin guard de rol: cualquier
 * colaborador reporta una incidencia. La ruta está detrás de la puerta de
 * autenticación de `proxy.ts`, así que sí exige sesión — y de ahí sale la
 * identidad, en vez de que el usuario escriba su nombre y correo a mano.
 *
 * ── De dónde sale la empresa acá, donde no hay ámbito ──
 * Nadie llamó a `requireITManagerPerms`: quien reporta no necesariamente es usuario del portal de
 * IT Manager (`resolverContextoEmpresa` exigiría una fila en `portal_users` con empresas
 * asignadas, y la mayoría de quienes reportan acá no la tiene). El ticket es de la empresa del
 * SOLICITANTE (§2 del diseño) — acá, literalmente la persona que lo está reportando —, así que se
 * resuelve con `empresaDelSolicitante`, que busca `employees.empresa_id` por correo ANTES de que
 * exista ningún ámbito. Mismo molde que `lib/rrhh/guard.ts` resolviendo correo→employee_id para
 * producir el alcance.
 */
export async function createTicketPublic(input: unknown): Promise<Resultado> {
  const quien = await identidad()
  if (!quien) return { error: 'Tu sesión expiró. Vuelve a iniciar sesión.' }

  const parsed = ticketPublicoSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const empresaId = await empresaDelSolicitante(quien.email)
  if (!empresaId) {
    return { error: 'No encontramos tu perfil en el padrón de colaboradores. Contacta a Recursos Humanos.' }
  }

  const prioridad: TicketPriority = parsed.data.type === 'incidente' ? 'alta' : 'media'

  const db = clienteConAmbito(ambitoUna(empresaId))
  const { data, error, empresa } = await db.insertar('tickets', {
    title: parsed.data.title,
    description: parsed.data.description,
    type: parsed.data.type,
    priority: prioridad,
    status: 'abierto',
    created_by: quien.nombre,
    created_by_email: quien.email,
    notes: `Sede: ${parsed.data.sede}`,
  })
  if (error) return falla({ message: error }, { porDefecto: 'No se pudo enviar tu solicitud. Intenta de nuevo.' })
  const nuevo = data[0] as { id: string }
  const number = await numeroDe(db, nuevo.id)

  await logTicket(db, empresa, quien.email, 'ticket_create', `Ticket #${number} reportado desde Soporte: ${parsed.data.title}`)

  if (debeNotificar(prioridad, 'ticket_creado')) {
    await notificarTicket({
      evento: 'ticket_creado',
      numero: number,
      titulo: parsed.data.title,
      prioridad,
      tipo: parsed.data.type,
      sede: parsed.data.sede,
      reportado_por: quien.nombre,
      url: RUTA_TICKETS,
    })
  }

  revalidatePath('/portales/soporte')
  await notifyITManagerChange()
  return { number }
}
