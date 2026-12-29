import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { aplicarAlcance, alcanzaA, type Alcance } from './alcance'
import type { Credito } from './creditos'

/**
 * La lectura de los días por compensación, por ámbito (empresa) y alcance (personas). Lanza si falla:
 * una lista vacía se leería como «no hay nada pendiente».
 */

const COLUMNAS =
  'id,employee_id,fecha,horas,dias_solicitados,dias,motivo,estado,solicitado_por_email,' +
  'resuelto_por_email,resolucion,anulado_por_email,motivo_anulacion,created_at'

/** Cuántos trae la pantalla: los más nuevos. Los pendientes van aparte y completos. */
export const TOPE_HISTORIAL = 300

const aCredito = (f: Record<string, unknown>): Credito => ({
  ...(f as unknown as Credito),
  horas: f.horas === null ? null : Number(f.horas),
  dias: Number(f.dias),
  dias_solicitados: Number(f.dias_solicitados),
})

/** Los de una persona, del más nuevo al más viejo. */
export async function getCreditosDe(ambito: Ambito, alcance: Alcance, employeeId: string): Promise<Credito[]> {
  if (!alcanzaA(alcance, employeeId)) return []
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_creditos_vacaciones', COLUMNAS)
    .eq('employee_id', employeeId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron leer los días por compensación: ${error.message}`)
  return (data ?? []).map(aCredito)
}

/** Todo lo que alcanza quien mira: los pendientes (del más viejo al más nuevo) y el historial. */
export async function getCreditos(
  ambito: Ambito,
  alcance: Alcance,
): Promise<{ pendientes: Credito[]; historial: Credito[] }> {
  const db = clienteConAmbito(ambito)
  const base = () => aplicarAlcance(db.tabla('rrhh_creditos_vacaciones', COLUMNAS), alcance, 'employee_id')
  const [pendientes, historial] = await Promise.all([
    base().eq('estado', 'pendiente').order('created_at', { ascending: true }),
    base().neq('estado', 'pendiente').order('created_at', { ascending: false }).limit(TOPE_HISTORIAL),
  ])
  const error = pendientes.error ?? historial.error
  if (error) throw new Error(`No se pudieron leer los días por compensación: ${error.message}`)
  return { pendientes: (pendientes.data ?? []).map(aCredito), historial: (historial.data ?? []).map(aCredito) }
}

/** Uno por id, dentro del ámbito, o null. El alcance lo comprueba quien llama. */
export async function getCredito(ambito: Ambito, id: string): Promise<Credito | null> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_creditos_vacaciones', COLUMNAS)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el registro: ${error.message}`)
  return data ? aCredito(data as Record<string, unknown>) : null
}
