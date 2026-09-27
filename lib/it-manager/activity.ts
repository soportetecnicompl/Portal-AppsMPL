import 'server-only'
import type { ClienteConAmbito } from '@/lib/empresas/cliente'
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
 *
 * ── La empresa del renglón sale de la FILA AFECTADA, no del ámbito ──
 * Un renglón de `activity_log` pertenece a la empresa de la cosa que cambió —el equipo, la
 * licencia, la persona—, no a la empresa "activa" de quien lo hizo. Por eso `empresaId` es un
 * parámetro y no se deduce acá.
 *
 * No es solo semántica: con `db.insertar` esto ROMPÍA toda mutación en el consolidado.
 * `db.insertar` llama a `empresaParaEscribir`, que LANZA con `tipo: 'varias'`, y el ámbito
 * consolidado no es un caso de borde —es el que `elegirAmbito` da por defecto a quien puede verlo—.
 * La escritura se aplicaba (el consolidado filtra con `in` y funciona) y después la acción
 * rechazaba: fila modificada y error en pantalla. La peor era `cerrarProceso` de RRHH, donde el
 * reintento contestaba "El proceso ya está cerrado".
 *
 * Sigue recibiendo el `db` ya armado (no el `ambito`) porque cada llamador —los de `actions.ts` y
 * los de `google-actions.ts`— ya tiene el suyo para su propia lectura o escritura, y sigue siendo
 * best-effort: un fallo se loguea pero no tumba la mutación que ya ocurrió. Lo que cambió es que en
 * consolidado ya no hay fallo que loguear.
 */
export async function logActivity(
  db: ClienteConAmbito,
  empresaId: string | null | undefined,
  actor: string,
  type: ActivityType,
  description: string,
  ids: { employeeId?: string | null; assetId?: string | null; licenseId?: string | null } = {},
) {
  const { error } = await db.insertarEnEmpresa('activity_log', empresaId, {
    type,
    description,
    employee_id: ids.employeeId ?? null,
    asset_id:    ids.assetId    ?? null,
    license_id:  ids.licenseId  ?? null,
    actor_email: actor,
  })
  if (error) console.error('[it-manager] no se pudo registrar la actividad', error)
}
