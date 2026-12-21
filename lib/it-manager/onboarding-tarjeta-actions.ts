'use server'
import { revalidatePath } from 'next/cache'
import { requireITManagerPerms } from './guard'
import { addComment, updateTicket } from './ticket-actions'
import { asignarConVinculados, assignLicense } from './actions'
import { idSchema, primerError } from './schemas'
import { clienteConAmbito } from '@/lib/empresas/cliente'

/** La forma de respuesta de las acciones de RRHH. */
export type Resultado = { ok: true } | { ok: false; error: string }

const NO_AUTORIZADO: Resultado = { ok: false, error: 'No tienes permiso para esta acción' }
const FUERA_DE_AMBITO = 'La tarea indicada no existe o está fuera de tu ámbito'
const MAX_VALOR = 500

const revalidar = () => revalidatePath('/portales/rrhh', 'layout')

/**
 * IT cierra desde la tarjeta una tarea de clase `ticket` (correo, accesos).
 *
 * ── Qué completa la tarea ──
 * NADA que se escriba en la tarea: el motor (`resolverTareas`, lib/rrhh/procesos.ts) deriva una
 * tarea `ticket` del ESTADO de su ticket —completada solo si está `resuelto`—. Por eso aquí no se
 * toca `completada`: resolver el ticket ES completar la tarea.
 *
 * ── Orden de las escrituras ──
 * 1. `valor` en la tarea (se puede reescribir sin daño si algo falla después).
 * 2. Comentario con el valor en el ticket.
 * 3. Ticket → `resuelto`: lo último, porque es lo que da la tarea por hecha. Si falla cualquier
 *    paso anterior, el ticket sigue abierto, la tarea sigue pendiente y se devuelve el error; IT
 *    puede reintentar (lo peor que pasa es un comentario repetido).
 *
 * Todas las validaciones (valor, carril, clase, ticket, estado del ticket) van ANTES de la primera
 * escritura: un rechazo no deja nada a medias.
 */
export async function completarTareaIt(tareaId: string, valor: string): Promise<Resultado> {
  const { perms, ambito } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(tareaId)
  if (!idOk.success) return { ok: false, error: primerError(idOk) }

  const limpio = (valor ?? '').trim()
  if (!limpio) return { ok: false, error: 'Escribe el valor que quedó creado (la cuenta de correo o la lista de accesos).' }
  if (limpio.length > MAX_VALOR) return { ok: false, error: `El valor es demasiado largo (máximo ${MAX_VALOR} caracteres).` }

  const db = clienteConAmbito(ambito)

  // Acotada por ámbito: una tarea de otra empresa no aparece, y `escribir` no tocaría su fila.
  const { data: tarea } = await db
    .tabla('rrhh_proceso_tareas', 'id,empresa_id,carril,clase,clave,ticket_id')
    .eq('id', tareaId)
    .maybeSingle()
  if (!tarea) return { ok: false, error: FUERA_DE_AMBITO }
  if (tarea.carril !== 'it') return { ok: false, error: 'Esta tarea es de RRHH: no se completa desde IT.' }
  if (tarea.clase !== 'ticket') return { ok: false, error: 'Esta tarea no se completa con un valor: se comprueba sola.' }
  if (!tarea.ticket_id) {
    return { ok: false, error: 'Esta tarea todavía no tiene ticket: no se puede completar hasta que se cree.' }
  }

  const { data: ticket } = await db
    .tabla('tickets', 'id,empresa_id,status')
    .eq('id', tarea.ticket_id)
    .maybeSingle()
  if (!ticket) return { ok: false, error: 'El ticket de esta tarea no existe o está fuera de tu ámbito' }
  if (ticket.empresa_id !== tarea.empresa_id) {
    return { ok: false, error: 'El ticket y la tarea son de empresas distintas: no se puede completar.' }
  }
  if (ticket.status === 'resuelto' || ticket.status === 'cancelado') {
    return { ok: false, error: `El ticket ya está ${ticket.status}: no se puede completar de nuevo.` }
  }

  const errorValor = await db.escribir('rrhh_proceso_tareas', tareaId, { valor: limpio }, 'Esa tarea')
  if (errorValor) return { ok: false, error: `No se pudo guardar el valor: ${errorValor}` }

  const comentario = await addComment({ ticket_id: ticket.id, message: `Tarea completada por IT: ${limpio}` })
  if (comentario.error) return { ok: false, error: `No se pudo comentar en el ticket: ${comentario.error}` }

  const resuelto = await updateTicket(ticket.id, { status: 'resuelto' })
  if (resuelto.error) return { ok: false, error: `No se pudo resolver el ticket: ${resuelto.error}` }

  revalidar()
  return { ok: true }
}

/**
 * El proceso de ingreso, abierto y dentro del ámbito, y de ahí el colaborador. Sin proceso no hay
 * a quién asignarle nada; uno de salida o ya cerrado tampoco.
 */
async function empleadoDelProceso(
  procesoId: string,
  ambito: Awaited<ReturnType<typeof requireITManagerPerms>>['ambito'],
): Promise<{ ok: true; employeeId: string } | { ok: false; error: string }> {
  const idOk = idSchema.safeParse(procesoId)
  if (!idOk.success) return { ok: false, error: primerError(idOk) }

  const { data: proceso } = await clienteConAmbito(ambito)
    .tabla('rrhh_procesos', 'id,employee_id,tipo,estado')
    .eq('id', procesoId)
    .maybeSingle()
  if (!proceso) return { ok: false, error: 'El proceso indicado no existe o está fuera de tu ámbito' }
  if (proceso.tipo !== 'onboarding') return { ok: false, error: 'Solo se asigna desde un proceso de ingreso.' }
  if (proceso.estado !== 'abierto' && proceso.estado !== 'bloqueado') {
    return { ok: false, error: 'El proceso ya está cerrado: no se le asigna nada.' }
  }
  return { ok: true, employeeId: proceso.employee_id as string }
}

type AccionAsignar = (id: string, employeeId: string) => Promise<{ error?: string; success?: true }>

/** Delega uno por uno y se detiene en el primer error. No escribe estado de tarea. */
async function asignarVarios(ids: string[], employeeId: string, accion: AccionAsignar): Promise<Resultado> {
  for (let i = 0; i < ids.length; i++) {
    const r = await accion(ids[i], employeeId)
    if (r.error) {
      const hechas = i > 0 ? ` (ya se asignaron ${i} de ${ids.length})` : ''
      return { ok: false, error: `${r.error}${hechas}` }
    }
  }
  revalidar()
  return { ok: true }
}

/** Asigna equipos (con sus vinculados) al colaborador del proceso. Las tareas derivadas se comprueban solas. */
export async function asignarEquipoIt(procesoId: string, assetIds: string[]): Promise<Resultado> {
  const { perms, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO
  if (!assetIds?.length) return { ok: false, error: 'Elige al menos un equipo.' }

  const emp = await empleadoDelProceso(procesoId, ambito)
  if (!emp.ok) return emp
  return asignarVarios(assetIds, emp.employeeId, asignarConVinculados)
}

/** Asigna licencias al colaborador del proceso. Las tareas derivadas se comprueban solas. */
export async function asignarLicenciasIt(procesoId: string, licenseIds: string[]): Promise<Resultado> {
  const { perms, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO
  if (!licenseIds?.length) return { ok: false, error: 'Elige al menos una licencia.' }

  const emp = await empleadoDelProceso(procesoId, ambito)
  if (!emp.ok) return emp
  return asignarVarios(licenseIds, emp.employeeId, assignLicense)
}
