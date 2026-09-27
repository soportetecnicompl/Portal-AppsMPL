import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { ActivityType } from './types'

/**
 * El log de actividad vive ACÁ y no en `actions.ts` a propósito.
 *
 * `actions.ts` empieza con `'use server'`, y en el App Router CADA export de
 * un módulo `'use server'` queda registrado como Server Action: es un endpoint
 * HTTP con un id determinístico que cualquiera que alcance la app puede
 * invocar por POST. Exportar `logActivity` desde ahí convertía un escritor sin
 * validación en una puerta pública: se podían fabricar filas de auditoría con
 * cualquier `actor_email`, o inundar la tabla. Y el log es una de las cinco
 * mitigaciones (§11 del diseño) de una credencial que puede resetear
 * contraseñas en todos los tenants — un log que cualquiera puede falsificar
 * deja de ser evidencia.
 *
 * `import 'server-only'` da lo que se buscaba —que el cliente no pueda
 * importarlo— sin publicar un endpoint. Es la misma forma que usa
 * `realtime.ts` para `notifyITManagerChange`, por esta misma razón.
 */

/**
 * Registra un movimiento. `actor` es el correo de la sesión: sin él el
 * historial no dice quién hizo el cambio, que era el hueco más grande de la
 * auditoría 2026-08-21.
 */
export async function logActivity(
  actor: string,
  type: ActivityType,
  description: string,
  ids: { employeeId?: string | null; assetId?: string | null; licenseId?: string | null } = {},
) {
  const sb = getSupabase()
  const { error } = await sb.from('activity_log').insert({
    type,
    description,
    employee_id: ids.employeeId ?? null,
    asset_id:    ids.assetId    ?? null,
    license_id:  ids.licenseId  ?? null,
    actor_email: actor,
  })
  // El log es best-effort: no debe tumbar la mutación que ya se hizo, pero
  // tampoco desaparecer en silencio.
  if (error) console.error('[it-manager] no se pudo registrar la actividad', error.message)
}
