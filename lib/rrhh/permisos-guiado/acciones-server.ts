import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { getAristasMando, miColaboradorId } from '../guard'
import type { RrhhRole } from '../permissions'
import { accionesGuiadas, type AccionesSolicitud, type FilaParaAcciones } from './acciones'
import { leerMandoCon, type Mando } from './etapas-server'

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

const FALLO_CADENA = '[permisos-guiados] no se pudo comprobar la cadena de mando de una solicitud'

/**
 * La cadena de mando de cada persona vista por el actor, con la misma regla que `leerMando`. El
 * organigrama y la ficha del actor se leen UNA vez; por persona solo su ficha y su jefe vigente.
 * `null` (otra empresa) no entra; una persona que no se pudo comprobar tampoco, y marca `incompleto`.
 */
export async function leerMandos(
  actor: Actor,
  employeeIds: readonly string[],
): Promise<{ mandos: Map<string, Mando>; incompleto: boolean }> {
  const mandos = new Map<string, Mando>()
  const ids = [...new Set(employeeIds)]
  if (ids.length === 0) return { mandos, incompleto: false }

  let base: Parameters<typeof leerMandoCon>[0]
  try {
    base = { aristas: await getAristasMando(), actorId: await miColaboradorId(actor.email) }
  } catch {
    console.error(FALLO_CADENA)
    return { mandos, incompleto: true }
  }

  let incompleto = false
  await Promise.all(ids.map(async id => {
    try {
      const mando = await leerMandoCon(base, actor.ambito, id)
      if (mando) mandos.set(id, mando)
    } catch {
      incompleto = true
      console.error(FALLO_CADENA)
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
