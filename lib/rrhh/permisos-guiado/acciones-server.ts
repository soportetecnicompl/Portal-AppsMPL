import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import type { RrhhRole } from '../permissions'
import { accionesGuiadas, type AccionesSolicitud, type FilaParaAcciones } from './acciones'
import { leerMando, type Mando } from './etapas-server'

/**
 * La proyección de botones de las solicitudes guiadas, armada en el servidor (ver `acciones.ts`).
 * Nunca lanza: una cadena de mando que no se pudo leer deja esa persona sin la etapa del jefe
 * (falla cerrado) y marca `incompleto` para que la página lo diga.
 */

interface Actor {
  email: string
  ambito: Ambito
  perms: { role: RrhhRole; canApprove: boolean }
}

/** La cadena de mando de cada persona vista por el actor. `null` de `leerMando` (otra empresa) no entra. */
export async function leerMandos(
  actor: Actor,
  employeeIds: readonly string[],
): Promise<{ mandos: Map<string, Mando>; incompleto: boolean }> {
  const mandos = new Map<string, Mando>()
  let incompleto = false
  await Promise.all([...new Set(employeeIds)].map(async id => {
    try {
      const mando = await leerMando(actor.ambito, id, actor.email)
      if (mando) mandos.set(id, mando)
    } catch {
      incompleto = true
    }
  }))
  return { mandos, incompleto }
}

export async function accionesDeSolicitudes(
  actor: Actor,
  filas: readonly (FilaParaAcciones & { id: string; employee_id: string })[],
  hoy: string,
): Promise<{ porId: Record<string, AccionesSolicitud>; incompleto: boolean }> {
  const guiadas = filas.filter(f => f.flujo === 2)
  // La cadena solo hace falta en la etapa del jefe.
  const { mandos, incompleto } = await leerMandos(
    actor, guiadas.filter(f => f.estado === 'pendiente').map(f => f.employee_id),
  )

  const porId: Record<string, AccionesSolicitud> = {}
  const quien = { email: actor.email, role: actor.perms.role, canApprove: actor.perms.canApprove }
  for (const f of guiadas) {
    const a = accionesGuiadas({ fila: f, actor: quien, mando: mandos.get(f.employee_id) ?? null, hoy })
    if (a.acciones.length > 0) porId[f.id] = a
  }
  return { porId, incompleto }
}
