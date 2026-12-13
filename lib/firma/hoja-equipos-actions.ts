'use server'
import { revalidatePath } from 'next/cache'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { idSchema, primerError } from '@/lib/it-manager/schemas'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { solicitarHojaEquipos, type RespuestaHoja } from './hoja-equipos-server'

// Botón manual «Pedir hoja de responsabilidad» del IT Manager (spec 2026-12-04-descargos-equipo
// §5.8). Solo exporta la acción: en un archivo 'use server' todo export es un endpoint. Los textos
// de aviso viven en `./hoja-equipos-avisos` (módulo puro) para que la vista los comparta.

const SIN_PERMISO = 'No tienes permiso para pedir la hoja de responsabilidad'
const SIN_EQUIPOS = 'La persona no tiene equipos asignados: no hay hoja que pedir'

export type ResultadoPedirHoja =
  | { ok: true; resultado: RespuestaHoja }
  | { ok: false; error: string }

/**
 * Pide la hoja de TODOS los equipos hoy asignados a la persona (no retirados). La lectura va por el
 * cliente con ámbito; `solicitarHojaEquipos` vuelve a comprobar persona y empresa de cada equipo.
 * `reenviar`: anula antes las pendientes vigentes que cubren esos equipos y emite un enlace nuevo.
 */
export async function pedirHojaEquipos(
  employeeId: string,
  opciones: { reenviar?: boolean } = {},
): Promise<ResultadoPedirHoja> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return { ok: false, error: SIN_PERMISO }

  const idOk = idSchema.safeParse(employeeId)
  if (!idOk.success) return { ok: false, error: primerError(idOk) }

  const { data, error } = await clienteConAmbito(ambito)
    .tabla('assets', 'id')
    .eq('assigned_to_id', employeeId)
    .neq('status', 'retired')
  if (error) return { ok: false, error: `No se pudieron leer los equipos de la persona: ${error.message}` }
  const ids = ((data ?? []) as { id: string }[]).map(f => f.id)
  if (ids.length === 0) return { ok: false, error: SIN_EQUIPOS }

  const resultado = await solicitarHojaEquipos({ email, ambito }, employeeId, ids, {
    reenviar: opciones.reenviar === true,
  })
  revalidatePath('/portales/it-manager', 'layout')
  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true, resultado }
}
