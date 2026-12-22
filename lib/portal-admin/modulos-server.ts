import 'server-only'
import { cache } from 'react'
import { getSupabase } from '@/lib/supabase/server'
import { buscarPortalPorId } from '@/lib/portales'
import { idsDeshabilitados, avisoDeModuloDeshabilitado, type FilaModulo } from './modulos'

/**
 * Los módulos deshabilitados, leídos de `portal_modulos`.
 *
 * `cache` de React: el layout, el guard y la página piden lo mismo en una misma petición y solo la
 * primera llega a la base.
 *
 * Si la lectura falla (la tabla todavía no existe porque la migración no se aplicó, o la base no
 * responde) devuelve el conjunto VACÍO y lo registra: todos los módulos quedan habilitados. Es a
 * propósito: esto es un interruptor de disponibilidad, no un control de acceso, y un fallo de
 * lectura no debe tumbar todo el portal. El control de acceso sigue en `user_portal_access`.
 */
export const getModulosDeshabilitados = cache(async (): Promise<Set<string>> => {
  const { data, error } = await getSupabase()
    .from('portal_modulos')
    .select('portal_id,habilitado')
  if (error) {
    console.error('[modulos] no se pudo leer portal_modulos:', error.code ?? error.message)
    return new Set()
  }
  return idsDeshabilitados((data ?? []) as FilaModulo[])
})

/** Todas las filas, con quién y cuándo, para la pantalla de Administración. */
export async function getEstadosDeModulos(): Promise<Map<string, FilaModulo>> {
  const { data, error } = await getSupabase()
    .from('portal_modulos')
    .select('portal_id,habilitado,actualizado_por,actualizado_el')
  if (error) {
    console.error('[modulos] no se pudo leer portal_modulos:', error.code ?? error.message)
    return new Map()
  }
  return new Map(((data ?? []) as FilaModulo[]).map(f => [f.portal_id, f]))
}

/** Lanzado por los guards de cada módulo cuando está deshabilitado. */
export class ErrorModuloDeshabilitado extends Error {
  constructor(public readonly portalId: string) {
    super(avisoDeModuloDeshabilitado(buscarPortalPorId(portalId)?.nombre ?? portalId))
    this.name = 'ErrorModuloDeshabilitado'
  }
}

/** Para los guards: lanza si el módulo está deshabilitado. Va ANTES de resolver permisos. */
export async function exigirModuloHabilitado(portalId: string): Promise<void> {
  if ((await getModulosDeshabilitados()).has(portalId)) throw new ErrorModuloDeshabilitado(portalId)
}
