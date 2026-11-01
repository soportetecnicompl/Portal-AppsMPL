import 'server-only'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { fechaEnHonduras } from '@/lib/fechas'
import { diasHasta } from '../documentos'
import { puedeResolver, TIPOS_APROBABLES, TODAVIA_NO, type ActorTramite } from './estados'
import { traducirError, TROZO_IDS } from './tramites-server'
import { aVisible, COLUMNAS_TRAMITE, esConstancia, type FilaTramite, type TramiteEnBandeja } from './tipos'

/**
 * El IO de la bandeja de RRHH. No decide quién entra (eso lo hace admin-actions.ts / la página con
 * `puedeResolverTramites`); sí calcula, por renglón, si quien mira puede aprobar o rechazar, con la
 * misma regla pura que aplica la acción (`puedeResolver`), para que la pantalla no ofrezca lo que la
 * acción va a negar.
 *
 * ── Qué entra en la bandeja ──
 * Primero TODOS los pendientes (hasta `LIMITE_BANDEJA`, los más atrasados primero), después los resueltos más nuevos hasta llenar
 * el tope. Con una sola lectura "los 300 más nuevos", un pendiente viejo quedaba fuera en cuanto se
 * juntaban 300 resueltos después de él: justo lo que RRHH tiene que ver. Si algo no entra, `truncada`
 * lo dice; nunca se corta en silencio. Las dos lecturas piden menos de las 1000 filas del `max_rows`.
 *
 * ── Doble cerrojo ──
 * Todo con `clienteConAmbito`, y cada fila (trámite y persona) se vuelve a comprobar con
 * `alcanzaAEmpresa`.
 *
 * Nada de `datos` sale de acá: cada fila pasa por `aVisible` (el texto resuelto puede llevar el sueldo
 * y la plantilla).
 */

export const LIMITE_BANDEJA = 300
/** Definidos en estados.ts (puro, lo usa también la pantalla); se re-exportan para admin-actions y sus tests. */
export { TIPOS_APROBABLES, TODAVIA_NO }
const SUJETO = 'El trámite'

/** Por qué quien mira no puede aprobar este trámite, o null si puede. */
export function motivoNoAprobar(t: FilaTramite, actor: ActorTramite): string | null {
  const d = puedeResolver(t, 'aprobada', actor)
  if (!d.ok) return d.error
  return TIPOS_APROBABLES.has(t.tipo) ? null : TODAVIA_NO
}

/**
 * ¿Quien mira puede bajar la constancia emitida de este trámite? Aprobada, con documento y con la
 * misma regla que `descargarDocumentoTramite`: la con sueldo, solo la dueña o alguien con compensación.
 */
export function puedeDescargarConstancia(t: FilaTramite, actor: ActorTramite): boolean {
  if (!esConstancia(t.tipo) || t.estado !== 'aprobada' || !t.documento_id) return false
  const propio = actor.employeeId !== null && actor.employeeId === t.employee_id
  return t.tipo !== 'constancia_con_sueldo' || propio || actor.canSeeCompensation
}

/**
 * Hasta `limite` filas de la empresa; `mas` si había más. Los pendientes, del más VIEJO al más nuevo:
 * si no caben todos, se cae el más reciente y no el más atrasado. Los resueltos, del más nuevo al más
 * viejo.
 */
async function leerTramites(
  ambito: Ambito, pendientes: boolean, limite: number,
): Promise<{ filas: FilaTramite[]; mas: boolean }> {
  const base = clienteConAmbito(ambito).tabla('rrhh_tramites', COLUMNAS_TRAMITE)
  const q = pendientes ? base.eq('estado', 'pendiente') : base.neq('estado', 'pendiente')
  // Se pide una de más: es la que dice que hubo corte. Con `limite` 0 igual se pide una.
  const { data, error } = await q.order('created_at', { ascending: pendientes }).limit(limite + 1)
  if (error) throw new Error(`No se pudo leer la bandeja de trámites: ${error.message}`)
  const filas = ((data ?? []) as FilaTramite[])
    .filter(t => alcanzaAEmpresa(ambito, t.empresa_id) && (t.estado === 'pendiente') === pendientes)
  return { filas: filas.slice(0, limite), mas: filas.length > limite }
}

/** Nombre y apellido de cada persona de la empresa, leídos por trozos (un in() largo no cabe en la URL). */
async function leerNombres(ambito: Ambito, ids: readonly string[]): Promise<Map<string, string>> {
  const nombres = new Map<string, string>()
  const unicos = [...new Set(ids)]
  const db = clienteConAmbito(ambito)
  for (let i = 0; i < unicos.length; i += TROZO_IDS) {
    const trozo = unicos.slice(i, i + TROZO_IDS)
    const delTrozo = new Set(trozo)
    const r = await db.tabla('employees', 'id,first_name,last_name,empresa_id').in('id', trozo)
    if (r.error) throw new Error(`No se pudieron leer los solicitantes: ${r.error.message}`)
    for (const e of (r.data ?? []) as { id: string; first_name: string | null; last_name: string | null; empresa_id: string }[]) {
      if (!delTrozo.has(e.id) || !alcanzaAEmpresa(ambito, e.empresa_id)) continue
      const nombre = `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim()
      if (nombre) nombres.set(e.id, nombre)
    }
  }
  return nombres
}

/**
 * La bandeja de quien mira. `hoy` es la fecha de Honduras (`fechaEnHonduras()` en la página): la
 * antigüedad de un pendiente se cuenta contra ella, nunca contra el reloj del servidor.
 */
export async function getBandeja(
  ambito: Ambito, actor: ActorTramite, hoy: string,
): Promise<{ tramites: TramiteEnBandeja[]; truncada: boolean }> {
  const pendientes = await leerTramites(ambito, true, LIMITE_BANDEJA)
  const resueltos = await leerTramites(ambito, false, LIMITE_BANDEJA - pendientes.filas.length)
  // Las dos lecturas no son atómicas: un trámite resuelto entre una y otra viene en las dos. Gana la
  // copia resuelta, que es la más nueva; la pendiente se descarta.
  const resueltosIds = new Set(resueltos.filas.map(t => t.id))
  const visibles = [...pendientes.filas.filter(t => !resueltosIds.has(t.id)), ...resueltos.filas]
  const nombres = await leerNombres(ambito, visibles.map(t => t.employee_id))

  return {
    truncada: pendientes.mas || resueltos.mas,
    tramites: visibles.map(t => {
      const rechazo = puedeResolver(t, 'rechazada', actor)
      return {
        ...aVisible(t),
        employee_id: t.employee_id,
        solicitante: nombres.get(t.employee_id) ?? t.solicitante_email,
        // Días desde que se pidió, contados en Honduras: un trámite de anoche a las 8 p. m. es de ayer.
        diasPendiente: t.estado === 'pendiente'
          ? Math.max(0, diasHasta(hoy, fechaEnHonduras(new Date(t.created_at))))
          : null,
        noAprobar: motivoNoAprobar(t, actor),
        noRechazar: rechazo.ok ? null : rechazo.error,
        descargaConstancia: puedeDescargarConstancia(t, actor),
      }
    }),
  }
}

/**
 * Aprueba una solicitud libre: solo registra la resolución. Estado y tipo en el WHERE, y todos los
 * campos de la resolución en el MISMO update (la base exige que lleguen juntos).
 */
export async function aprobarLibreEn(ambito: Ambito, id: string, email: string, resolucion: string): Promise<string | null> {
  const error = await clienteConAmbito(ambito).escribir('rrhh_tramites', id, {
    estado: 'aprobada', resuelto_por_email: email, resuelto_el: new Date().toISOString(), resolucion,
  }, SUJETO, { estado: 'pendiente', tipo: 'libre' })
  return error === null ? null : traducirError(error)
}

/** Rechaza cualquier pendiente, con su motivo. Estado en el WHERE, un solo update. */
export async function rechazarTramiteEn(ambito: Ambito, id: string, email: string, motivo: string): Promise<string | null> {
  const error = await clienteConAmbito(ambito).escribir('rrhh_tramites', id, {
    estado: 'rechazada', resuelto_por_email: email, resuelto_el: new Date().toISOString(), resolucion: motivo,
  }, SUJETO, { estado: 'pendiente' })
  return error === null ? null : traducirError(error)
}
